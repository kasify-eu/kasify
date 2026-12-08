package eu.kasify.db

import eu.kasify.db.model.InvoicesTable
import eu.kasify.db.model.IssuersTable
import eu.kasify.db.model.PropertiesTable
import eu.kasify.model.Issuer
import eu.kasify.model.IssuerWithStats
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.count
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insertReturning
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.uuid.Uuid

/** Issuers of an account (INV-001). The service checks the caller owns the account. */
open class IssuersRepository {
    open suspend fun list(
        accountId: Uuid,
        includeArchived: Boolean,
    ): List<IssuerWithStats> =
        dbQuery {
            val issuers =
                IssuersTable
                    .selectAll()
                    .where {
                        (IssuersTable.accountId eq accountId) and
                            (if (includeArchived) Op.TRUE else IssuersTable.archivedAt.isNull())
                    }.orderBy(IssuersTable.isDefault to SortOrder.DESC, IssuersTable.legalName to SortOrder.ASC)
                    .map { Issuer.from(it) }
            val counts = invoiceCounts(issuers.map { it.id })
            issuers.map { IssuerWithStats(it, counts[it.id] ?: 0) }
        }

    open suspend fun get(id: Uuid): IssuerWithStats? =
        dbQuery {
            IssuersTable
                .selectAll()
                .where { IssuersTable.id eq id }
                .singleOrNull()
                ?.let { Issuer.from(it) }
                ?.let { IssuerWithStats(it, invoiceCounts(listOf(it.id))[it.id] ?: 0) }
        }

    /** The default issuer of the account, if any. */
    open suspend fun getDefault(accountId: Uuid): Issuer? =
        dbQuery {
            IssuersTable
                .selectAll()
                .where { (IssuersTable.accountId eq accountId) and (IssuersTable.isDefault eq true) }
                .singleOrNull()
                ?.let { Issuer.from(it) }
        }

    /**
     * Inserts [issuer] (its id, timestamps and default flag are ignored). The account's first
     * issuer is always the default; [makeDefault] makes the new one the default otherwise.
     */
    open suspend fun create(
        issuer: Issuer,
        makeDefault: Boolean,
    ): Issuer =
        dbQuery {
            val now = OffsetDateTime.now(ZoneOffset.UTC)
            val first = IssuersTable.selectAll().where { IssuersTable.accountId eq issuer.accountId }.empty()
            val isDefault = first || makeDefault
            if (isDefault) unsetDefault(issuer.accountId)
            IssuersTable
                .insertReturning {
                    it[IssuersTable.accountId] = issuer.accountId
                    it[IssuersTable.isDefault] = isDefault
                    writeFields(it, issuer)
                    it[IssuersTable.createdAt] = now
                    it[IssuersTable.updatedAt] = now
                }.single()
                .let { Issuer.from(it) }
        }

    /** Writes every editable field of [issuer]. */
    open suspend fun update(issuer: Issuer): Issuer =
        dbQuery {
            IssuersTable.update({ IssuersTable.id eq issuer.id }) {
                writeFields(it, issuer)
                it[IssuersTable.archivedAt] = issuer.archivedAt
                it[IssuersTable.updatedAt] = OffsetDateTime.now(ZoneOffset.UTC)
            }
            IssuersTable
                .selectAll()
                .where { IssuersTable.id eq issuer.id }
                .single()
                .let { Issuer.from(it) }
        }

    /** Makes [id] the account's default issuer, unsetting the previous one. */
    open suspend fun makeDefault(
        accountId: Uuid,
        id: Uuid,
    ) = dbQuery {
        unsetDefault(accountId, except = id)
        IssuersTable.update({ IssuersTable.id eq id }) {
            it[IssuersTable.isDefault] = true
            it[IssuersTable.updatedAt] = OffsetDateTime.now(ZoneOffset.UTC)
        }
    }

    /**
     * Archives an issuer; the properties assigned to it go back to the default issuer. When it was
     * the default, [newDefaultId] (another issuer of the account) becomes the default.
     */
    open suspend fun archive(
        issuer: Issuer,
        newDefaultId: Uuid?,
    ) = dbQuery {
        val now = OffsetDateTime.now(ZoneOffset.UTC)
        IssuersTable.update({ IssuersTable.id eq issuer.id }) {
            it[IssuersTable.isDefault] = false
            it[IssuersTable.archivedAt] = now
            it[IssuersTable.updatedAt] = now
        }
        newDefaultId?.let { id ->
            IssuersTable.update({ IssuersTable.id eq id }) {
                it[IssuersTable.isDefault] = true
                it[IssuersTable.updatedAt] = now
            }
        }
        PropertiesTable.update({ PropertiesTable.issuerId eq issuer.id }) { it[PropertiesTable.issuerId] = null }
    }

    open suspend fun unarchive(id: Uuid) =
        dbQuery {
            IssuersTable.update({ IssuersTable.id eq id }) {
                it[IssuersTable.archivedAt] = null
                it[IssuersTable.updatedAt] = OffsetDateTime.now(ZoneOffset.UTC)
            }
        }

    /**
     * Deletes an issuer without invoices; its properties go back to the default. When it was the
     * default, [newDefaultId] becomes the default.
     */
    open suspend fun delete(
        issuer: Issuer,
        newDefaultId: Uuid?,
    ) = dbQuery {
        PropertiesTable.update({ PropertiesTable.issuerId eq issuer.id }) { it[PropertiesTable.issuerId] = null }
        IssuersTable.deleteWhere { IssuersTable.id eq issuer.id }
        newDefaultId?.let { id ->
            IssuersTable.update({ IssuersTable.id eq id }) { it[IssuersTable.isDefault] = true }
        }
    }

    private fun unsetDefault(
        accountId: Uuid,
        except: Uuid? = null,
    ) {
        IssuersTable.update({
            (IssuersTable.accountId eq accountId) and (IssuersTable.isDefault eq true) and
                (except?.let { IssuersTable.id neq it } ?: Op.TRUE)
        }) { it[IssuersTable.isDefault] = false }
    }

    private fun writeFields(
        it: UpdateBuilder<*>,
        issuer: Issuer,
    ) {
        it[IssuersTable.type] = issuer.type
        it[IssuersTable.legalName] = issuer.legalName
        it[IssuersTable.taxId] = issuer.taxId
        it[IssuersTable.vatNumber] = issuer.vatNumber
        it[IssuersTable.address] = issuer.address
        it[IssuersTable.postalCode] = issuer.postalCode
        it[IssuersTable.city] = issuer.city
        it[IssuersTable.province] = issuer.province
        it[IssuersTable.provinceId] = issuer.provinceId
        it[IssuersTable.cityId] = issuer.cityId
        it[IssuersTable.countryId] = issuer.countryId
        it[IssuersTable.taxRegime] = issuer.taxRegime
        it[IssuersTable.email] = issuer.email
        it[IssuersTable.phone] = issuer.phone
        it[IssuersTable.footerText] = issuer.footerText
    }

    private fun invoiceCounts(issuerIds: List<Uuid>): Map<Uuid, Long> {
        if (issuerIds.isEmpty()) return emptyMap()
        val count = InvoicesTable.id.count()
        return InvoicesTable
            .select(InvoicesTable.issuerId, count)
            .where { InvoicesTable.issuerId inList issuerIds }
            .groupBy(InvoicesTable.issuerId)
            .associate { it[InvoicesTable.issuerId] to it[count] }
    }
}
