package eu.kasify.routes

import eu.kasify.authenticatedAndRateLimited
import eu.kasify.model.api.Issuer
import eu.kasify.model.api.IssuersResponse
import eu.kasify.model.api.requests.IssuerPatch
import eu.kasify.model.api.requests.IssuerRequest
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.security.getKasifyUser
import eu.kasify.services.invoicing.IssuerService
import eu.kasify.versionedRouting
import io.ktor.http.HttpStatusCode
import io.ktor.openapi.jsonSchema
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.describe
import io.ktor.server.routing.patch
import io.ktor.server.routing.post
import io.ktor.utils.io.ExperimentalKtorApi
import org.koin.ktor.ext.inject
import kotlin.uuid.Uuid

private const val ISSUER_BAD_REQUEST =
    "Invalid issuer. Codes: issuers.invalid (missing or too long fields, bad email), issuers.unknown_country"

internal fun ApplicationCall.pathUuid(
    name: String,
    what: String,
): Uuid =
    parameters[name]?.let { runCatching { Uuid.parse(it) }.getOrNull() }
        ?: throw BadParamRequestException(Errors.ERROR_FIELD_INCORRECT_FORMAT.format(what))

/**
 * Issuers of the caller's account (specs/invoicing.md, INV-001). Each account member manages the
 * issuers of their own account; crew never reach another account's issuers.
 */
@OptIn(ExperimentalKtorApi::class)
fun Application.configureIssuersRouting() {
    val issuerService by inject<IssuerService>()

    versionedRouting {
        authenticatedAndRateLimited {
            get("/issuers") {
                val user = call.getKasifyUser()
                val includeArchived = call.request.queryParameters["include_archived"] == "true"
                call.respond(IssuersResponse(issuerService.list(user.accountId, includeArchived)))
            }.describe {
                tag("Invoicing")
                summary = "List issuers"
                description = "The issuers of the caller's account, the default first. Archived ones only with `include_archived=true`."
                parameters { query("include_archived") { description = "Also list archived issuers (default false)" } }
                responses {
                    HttpStatusCode.OK {
                        description = "The issuers"
                        schema = jsonSchema<IssuersResponse>()
                    }
                }
            }

            post("/issuers") {
                val user = call.getKasifyUser()
                val request = call.receive<IssuerRequest>()
                call.respond(HttpStatusCode.Created, issuerService.create(user.accountId, request))
            }.describe {
                tag("Invoicing")
                summary = "Create an issuer"
                description =
                    "Adds who issues the invoices of some properties. The account's first issuer is always the default; " +
                    "`is_default: true` makes a later one the default."
                requestBody {
                    required = true
                    schema = jsonSchema<IssuerRequest>()
                }
                responses {
                    HttpStatusCode.Created {
                        description = "The issuer"
                        schema = jsonSchema<Issuer>()
                    }
                    HttpStatusCode.BadRequest { description = ISSUER_BAD_REQUEST }
                }
            }

            get("/issuers/{id}") {
                val user = call.getKasifyUser()
                call.respond(issuerService.get(user.accountId, call.pathUuid("id", "Issuer id")))
            }.describe {
                tag("Invoicing")
                summary = "Get an issuer"
                parameters { path("id") { description = "Issuer id" } }
                responses {
                    HttpStatusCode.OK {
                        description = "The issuer"
                        schema = jsonSchema<Issuer>()
                    }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: issuers.not_found)" }
                }
            }

            patch("/issuers/{id}") {
                val user = call.getKasifyUser()
                val patch = call.receive<IssuerPatch>()
                call.respond(issuerService.patch(user.accountId, call.pathUuid("id", "Issuer id"), patch))
            }.describe {
                tag("Invoicing")
                summary = "Update an issuer"
                description =
                    "Omitted fields are left unchanged; an empty string clears an optional text field. `is_default: true` " +
                    "makes it the default; `archived: true` archives it (its properties go back to the default issuer)."
                parameters { path("id") { description = "Issuer id" } }
                requestBody {
                    required = true
                    schema = jsonSchema<IssuerPatch>()
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The updated issuer"
                        schema = jsonSchema<Issuer>()
                    }
                    HttpStatusCode.BadRequest { description = ISSUER_BAD_REQUEST }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: issuers.not_found)" }
                    HttpStatusCode.Conflict {
                        description =
                            "The issuer has invoices and the tax ID changes (issuers.tax_id_locked); archiving the default " +
                            "with several issuers left (issuers.default_required); making an archived issuer the default " +
                            "(issuers.archived)"
                    }
                }
            }

            delete("/issuers/{id}") {
                val user = call.getKasifyUser()
                issuerService.delete(user.accountId, call.pathUuid("id", "Issuer id"))
                call.respond(HttpStatusCode.NoContent)
            }.describe {
                tag("Invoicing")
                summary = "Delete an issuer"
                description = "Only issuers without invoices; archive the others. Its properties go back to the default issuer."
                parameters { path("id") { description = "Issuer id" } }
                responses {
                    HttpStatusCode.NoContent { description = "Deleted" }
                    HttpStatusCode.NotFound { description = "Not found or another account's (code: issuers.not_found)" }
                    HttpStatusCode.Conflict {
                        description = "The issuer has invoices (issuers.has_invoices) or is the default with several issuers left (issuers.default_required)"
                    }
                }
            }
        }
    }
}
