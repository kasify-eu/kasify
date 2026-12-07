package eu.kasify.routes

import eu.kasify.authenticatedAndRateLimited
import eu.kasify.db.TaxRatesRepository
import eu.kasify.model.api.TaxRate
import eu.kasify.model.api.TaxRatesResponse
import eu.kasify.routes.exceptions.BadParamRequestException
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

/** Tax rates in force, for the charges form (CHG-003). Any authenticated user. */
@OptIn(ExperimentalKtorApi::class)
fun Application.configureTaxRatesRouting() {
    val taxRatesRepository by inject<TaxRatesRepository>()

    versionedRouting {
        authenticatedAndRateLimited {
            get("/tax-rates") {
                val country = call.request.queryParameters["country"]?.takeIf { it.isNotBlank() }
                if (country != null && !Regex("^[A-Za-z]{2}$").matches(country)) {
                    throw BadParamRequestException("country must be an ISO 3166-1 alpha-2 code")
                }
                val date =
                    call.request.queryParameters["date"]?.let {
                        try {
                            LocalDate.parse(it)
                        } catch (e: DateTimeParseException) {
                            throw BadParamRequestException("date must be an ISO date (YYYY-MM-DD)", cause = e)
                        }
                    } ?: LocalDate.now()
                val rates = taxRatesRepository.listInForce(country, date).map { TaxRate.from(it) }
                call.respond(TaxRatesResponse(rates))
            }.describe {
                tag("Booking charges")
                summary = "List tax rates"
                description = "Tax rates in force on a date. Rates are strings with two decimals (\"10.00\")."
                parameters {
                    query("country") { description = "ISO 3166-1 alpha-2 country code (e.g. ES). Default: all" }
                    query("date") { description = "ISO date the rates must be in force on. Default: today" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "Rates in force"
                        schema = jsonSchema<TaxRatesResponse>()
                    }
                    HttpStatusCode.BadRequest { description = "Invalid `country` or `date`" }
                }
            }
        }
    }
}
