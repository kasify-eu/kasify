package eu.kasify.model.api

import eu.kasify.db.model.TaxCategory
import eu.kasify.db.model.TaxRegime
import eu.kasify.serialization.JavaLocalDateSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.LocalDate
import kotlin.uuid.Uuid

@Serializable
data class TaxRate(
    val id: Uuid,
    // ISO 3166-1 alpha-2.
    val country: String?,
    // Null = the whole country; ES-CN, ES-CE, ES-ML for special fiscal regions.
    @SerialName("region_code")
    val regionCode: String? = null,
    val regime: TaxRegime,
    val category: TaxCategory,
    val rate: String,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("valid_from")
    val validFrom: LocalDate,
    @Serializable(with = JavaLocalDateSerializer::class)
    @SerialName("valid_to")
    val validTo: LocalDate? = null,
    @SerialName("legal_reference")
    val legalReference: String? = null,
) {
    companion object {
        fun from(rate: eu.kasify.model.TaxRate): TaxRate =
            TaxRate(
                id = rate.id,
                country = rate.countryCode,
                regionCode = rate.regionCode,
                regime = rate.regime,
                category = rate.category,
                rate = formatRate(rate.rate),
                validFrom = rate.validFrom,
                validTo = rate.validTo,
                legalReference = rate.legalReference,
            )
    }
}

@Serializable
data class TaxRatesResponse(
    @SerialName("tax_rates")
    val taxRates: List<TaxRate>,
)
