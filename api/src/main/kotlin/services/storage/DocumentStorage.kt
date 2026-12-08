package eu.kasify.services.storage

import aws.sdk.kotlin.runtime.auth.credentials.StaticCredentialsProvider
import aws.sdk.kotlin.services.s3.S3Client
import aws.sdk.kotlin.services.s3.model.GetObjectRequest
import aws.sdk.kotlin.services.s3.model.PutObjectRequest
import aws.smithy.kotlin.runtime.content.ByteStream
import aws.smithy.kotlin.runtime.content.toByteArray
import aws.smithy.kotlin.runtime.net.url.Url
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths
import java.nio.file.StandardOpenOption
import java.util.concurrent.ConcurrentHashMap

/**
 * Private documents (issued invoice PDFs). Never public: they're only served through the API
 * after an ownership check. Keys are namespaced per account (`accounts/{account_id}/...`).
 * Documents are written once and never overwritten nor deleted by Kasify (in production the R2
 * bucket also has a retention lock).
 */
interface DocumentStorage {
    suspend fun put(
        key: String,
        content: ByteArray,
        contentType: String,
    )

    /** The document's bytes, or null when the key doesn't exist. */
    suspend fun get(key: String): ByteArray?
}

/** The private R2 bucket (`BUCKET_PRIVATE`), with the same credentials as the public one. */
class R2DocumentStorage(
    private val bucket: String,
    private val endpoint: String,
    private val accessKeyId: String,
    private val secretAccessKey: String,
) : DocumentStorage {
    private val logger = KotlinLogging.logger {}

    private val client: S3Client by lazy {
        S3Client {
            region = "auto"
            endpointUrl = Url.parse(endpoint)
            credentialsProvider =
                StaticCredentialsProvider {
                    this.accessKeyId = this@R2DocumentStorage.accessKeyId
                    this.secretAccessKey = this@R2DocumentStorage.secretAccessKey
                }
        }
    }

    override suspend fun put(
        key: String,
        content: ByteArray,
        contentType: String,
    ) {
        logger.info { "Storing private document: $key (${content.size} bytes)" }
        client.putObject(
            PutObjectRequest {
                this.bucket = this@R2DocumentStorage.bucket
                this.key = key
                this.contentType = contentType
                this.body = ByteStream.fromBytes(content)
            },
        )
    }

    override suspend fun get(key: String): ByteArray? =
        try {
            client.getObject(
                GetObjectRequest {
                    this.bucket = this@R2DocumentStorage.bucket
                    this.key = key
                },
            ) { response -> response.body?.toByteArray() }
        } catch (e: aws.sdk.kotlin.services.s3.model.NoSuchKey) {
            logger.warn(e) { "Private document not found: $key" }
            null
        }
}

/**
 * A folder on disk, for local development without `BUCKET_PRIVATE` (default `data/documents`,
 * git-ignored). Refused in production by the startup validation.
 */
class LocalDocumentStorage(
    private val root: Path = Paths.get("data", "documents"),
) : DocumentStorage {
    private fun pathOf(key: String): Path {
        val path = root.resolve(key).normalize()
        require(path.startsWith(root.normalize())) { "Invalid document key: $key" }
        return path
    }

    override suspend fun put(
        key: String,
        content: ByteArray,
        contentType: String,
    ) = withContext(Dispatchers.IO) {
        val path = pathOf(key)
        Files.createDirectories(path.parent)
        // CREATE_NEW: documents are never overwritten, like the bucket's retention lock.
        Files.write(path, content, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)
        Unit
    }

    override suspend fun get(key: String): ByteArray? =
        withContext(Dispatchers.IO) {
            val path = pathOf(key)
            if (Files.exists(path)) Files.readAllBytes(path) else null
        }
}

/** In memory, for tests. */
class InMemoryDocumentStorage : DocumentStorage {
    val documents = ConcurrentHashMap<String, ByteArray>()

    override suspend fun put(
        key: String,
        content: ByteArray,
        contentType: String,
    ) {
        check(documents.putIfAbsent(key, content) == null) { "Document already exists: $key" }
    }

    override suspend fun get(key: String): ByteArray? = documents[key]
}
