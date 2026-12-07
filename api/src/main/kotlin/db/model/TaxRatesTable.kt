package eu.kasify.db.model

import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.datetime.timestampWithTimeZone
import org.jetbrains.exposed.v1.javatime.date

/** Dated tax rates per country (or fiscal region), regime and category. Maintained by migrations. */
object TaxRatesTable : Table(name = "tax_rates") {
    val id = uuid("id").autoGenerate()
    val countryId = reference("country_id", CountriesTable.id)

    // NULL = the whole country; ES-CN (Canary Islands), ES-CE (Ceuta), ES-ML (Melilla).
    val regionCode = text("region_code").nullable()
    val regime = dbValueEnumeration("regime", "tax_regime", TaxRegime.entries)
    val category = dbValueEnumeration("category", "tax_category", TaxCategory.entries)
    val rate = decimal("rate", precision = 5, scale = 2)
    val validFrom = date("valid_from")
    val validTo = date("valid_to").nullable()
    val legalReference = text("legal_reference").nullable()
    val createdAt = timestampWithTimeZone("created_at")

    override val primaryKey = PrimaryKey(id)
}
