package eu.kasify.routes

import eu.kasify.authenticatedAndRateLimited
import eu.kasify.db.PropertiesRepository
import eu.kasify.model.api.RevenueReport
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.routes.exceptions.ForbiddenException
import eu.kasify.routes.extensions.getProperty
import eu.kasify.security.getKasifyUser
import eu.kasify.services.AuthorizationService
import eu.kasify.services.BookingChargesService
import eu.kasify.versionedRouting
import io.ktor.http.HttpStatusCode
import io.ktor.openapi.jsonSchema
import io.ktor.server.application.Application
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.describe
import io.ktor.utils.io.ExperimentalKtorApi
import org.koin.ktor.ext.inject
import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import kotlin.uuid.Uuid

private const val MAX_REPORT_DAYS = 366L

/** Revenue and VAT reports (CHG-008). Only the properties the caller owns. */
@OptIn(ExperimentalKtorApi::class)
fun Application.configureReportsRouting() {
    val chargesService by inject<BookingChargesService>()
    val propertiesRepository by inject<PropertiesRepository>()
    val authorizationService by inject<AuthorizationService>()

    versionedRouting {
        authenticatedAndRateLimited {
            get("/reports/revenue") {
                val user = call.getKasifyUser()
                val from = call.request.queryParameters["from"]?.let(::parseDateOrNull)
                val to = call.request.queryParameters["to"]?.let(::parseDateOrNull)
                if (from == null || to == null || from.isAfter(to) || ChronoUnit.DAYS.between(from, to) >= MAX_REPORT_DAYS) {
                    throw BadParamRequestException(Errors.ERROR_REPORTS_INVALID_RANGE, code = Errors.CODE_REPORTS_INVALID_RANGE)
                }
                val propertyId =
                    call.request.queryParameters["property_id"]?.let { raw ->
                        val id =
                            runCatching { Uuid.parse(raw) }.getOrNull()
                                ?: throw BadParamRequestException(Errors.ERROR_INVALID_PROPERTY_ID_FORMAT)
                        val property = call.getProperty(propertiesRepository, id)
                        if (!authorizationService.getAccess(user, property).isAccountMember) {
                            throw ForbiddenException("Owner access required.")
                        }
                        id
                    }
                call.respond(chargesService.revenueReport(user.accountId, propertyId, from, to))
            }.describe {
                tag("Booking charges")
                summary = "Revenue report"
                description =
                    "Charges and VAT per month of tax point date, with base and tax per rate, for the properties " +
                    "the caller owns. Cancelled bookings are reported apart."
                parameters {
                    query("from") { description = "First day (ISO date), required" }
                    query("to") { description = "Last day (ISO date), required. At most 366 days after `from`" }
                    query("property_id") { description = "Only this property (must be owned by the caller)" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The report"
                        schema = jsonSchema<RevenueReport>()
                    }
                    HttpStatusCode.BadRequest { description = "Missing or invalid range (code: reports.invalid_range)" }
                    HttpStatusCode.Forbidden { description = "The property isn't owned by the caller" }
                    HttpStatusCode.NotFound { description = "Property not found" }
                }
            }
        }
    }
}

private fun parseDateOrNull(value: String): LocalDate? =
    try {
        LocalDate.parse(value)
    } catch (_: DateTimeParseException) {
        null
    }
