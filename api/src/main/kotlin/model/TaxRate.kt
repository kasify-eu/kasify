package eu.kasify.model

import eu.kasify.db.model.CountriesTable
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxRatesTable
import eu.kasify.db.model.TaxRegime
import org.jetbrains.exposed.v1.core.ResultRow
import java.math.BigDecimal
import java.time.LocalDate
import kotlin.uuid.Uuid

/** A row of `tax_rates`: the rate for a country (or region), regime and category between two dates. */
data class TaxRate(
    val id: Uuid,
    val countryId: Uuid,
    val countryCode: String?,
    val regionCode: String?,
    val regime: TaxRegime,
    val category: TaxCategory,
    val rate: BigDecimal,
    val validFrom: LocalDate,
    val validTo: LocalDate?,
    val legalReference: String?,
) {
    companion object {
        fun from(row: ResultRow): TaxRate =
            TaxRate(
                id = row[TaxRatesTable.id],
                countryId = row[TaxRatesTable.countryId],
                countryCode = if (row.hasValue(CountriesTable.alpha2)) row[CountriesTable.alpha2] else null,
                regionCode = row[TaxRatesTable.regionCode],
                regime = row[TaxRatesTable.regime],
                category = row[TaxRatesTable.category],
                rate = row[TaxRatesTable.rate],
                validFrom = row[TaxRatesTable.validFrom],
                validTo = row[TaxRatesTable.validTo],
                legalReference = row[TaxRatesTable.legalReference],
            )
    }
}

/** Outcome of looking up the rate for a category, place and date. */
sealed interface TaxRateLookup {
    data class Found(
        val rate: TaxRate,
    ) : TaxRateLookup

    /** No rate in force on that date, but there are later ones: the category wasn't taxed yet. */
    data object NotYetInForce : TaxRateLookup

    /** No rate at all for that place and category. */
    data object NotConfigured : TaxRateLookup
}
