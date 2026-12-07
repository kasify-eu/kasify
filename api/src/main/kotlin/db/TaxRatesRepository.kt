package eu.kasify.db

import eu.kasify.db.model.CountriesTable
import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxRatesTable
import eu.kasify.model.TaxRate
import eu.kasify.model.TaxRateLookup
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.greaterEq
import org.jetbrains.exposed.v1.core.innerJoin
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.jdbc.selectAll
import java.time.LocalDate
import kotlin.uuid.Uuid

/** Reads `tax_rates`. Rows are maintained by migrations, never by the API. */
open class TaxRatesRepository {
    /**
     * The rate in force on [date] for [category] at a property in [countryId] / [regionCode].
     *
     * A property in a special fiscal region (Canary Islands, Ceuta, Melilla) only matches rows of
     * that region and never falls back to the country's: those regions are outside the VAT
     * territory, so a Spanish VAT rate would be wrong there (CHG-003).
     */
    open suspend fun findRate(
        countryId: Uuid,
        regionCode: String?,
        category: TaxCategory,
        date: LocalDate,
    ): TaxRateLookup =
        dbQuery {
            val place = placeCondition(countryId, regionCode) and (TaxRatesTable.category eq category)
            val matches = TaxRatesTable.selectAll().where { place and inForceOn(date) }.map { TaxRate.from(it) }
            // The tax_rates_no_overlap constraint (V5) makes this impossible; never pick one silently.
            check(matches.size <= 1) {
                "${matches.size} tax rates in force for $category on $date (country $countryId, region $regionCode)"
            }
            val inForce = matches.singleOrNull()
            when {
                inForce != null -> TaxRateLookup.Found(inForce)
                TaxRatesTable.selectAll().where { place and (TaxRatesTable.validFrom greater date) }.any() ->
                    TaxRateLookup.NotYetInForce
                else -> TaxRateLookup.NotConfigured
            }
        }

    /** Rates in force on [date], optionally for one country (ISO 3166-1 alpha-2). */
    open suspend fun listInForce(
        countryAlpha2: String?,
        date: LocalDate,
    ): List<TaxRate> =
        dbQuery {
            TaxRatesTable
                .innerJoin(CountriesTable, { TaxRatesTable.countryId }, { CountriesTable.id })
                .selectAll()
                .where {
                    val country: Op<Boolean> =
                        countryAlpha2?.let { CountriesTable.alpha2 eq it.uppercase() } ?: Op.TRUE
                    country and inForceOn(date)
                }.orderBy(
                    CountriesTable.alpha2 to SortOrder.ASC,
                    TaxRatesTable.regionCode to SortOrder.ASC_NULLS_FIRST,
                    TaxRatesTable.category to SortOrder.ASC,
                ).map { TaxRate.from(it) }
        }

    private fun placeCondition(
        countryId: Uuid,
        regionCode: String?,
    ): Op<Boolean> =
        (TaxRatesTable.countryId eq countryId) and
            (regionCode?.let { TaxRatesTable.regionCode eq it } ?: TaxRatesTable.regionCode.isNull())

    private fun inForceOn(date: LocalDate): Op<Boolean> =
        (TaxRatesTable.validFrom lessEq date) and
            (TaxRatesTable.validTo.isNull() or (TaxRatesTable.validTo greaterEq date))
}
