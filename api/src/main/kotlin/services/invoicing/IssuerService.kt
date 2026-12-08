package eu.kasify.services.invoicing

import eu.kasify.db.GeoRepository
import eu.kasify.db.IssuersRepository
import eu.kasify.db.model.IssuerType
import eu.kasify.db.model.TaxRegime
import eu.kasify.model.Country
import eu.kasify.model.Issuer
import eu.kasify.model.IssuerWithStats
import eu.kasify.model.Property
import eu.kasify.model.api.requests.IssuerPatch
import eu.kasify.model.api.requests.IssuerRequest
import eu.kasify.model.api.requests.normalizeSpanishTaxId
import eu.kasify.routes.Errors
import eu.kasify.routes.exceptions.BadParamRequestException
import eu.kasify.routes.exceptions.ConflictException
import eu.kasify.routes.exceptions.NotFoundException
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.uuid.Uuid
import eu.kasify.model.api.Issuer as ApiIssuer

/** Issuers of an account (INV-001, INV-002). The routes check the caller is an account member. */
class IssuerService(
    private val issuersRepository: IssuersRepository = IssuersRepository(),
    private val geoRepository: GeoRepository = GeoRepository(),
) {
    suspend fun list(
        accountId: Uuid,
        includeArchived: Boolean,
    ): List<ApiIssuer> = toApi(issuersRepository.list(accountId, includeArchived))

    suspend fun get(
        accountId: Uuid,
        id: Uuid,
    ): ApiIssuer = toApi(listOf(require(accountId, id))).single()

    /** The account's issuer [id], or 404 (also when it belongs to another account). */
    suspend fun require(
        accountId: Uuid,
        id: Uuid,
    ): IssuerWithStats =
        issuersRepository.get(id)?.takeIf { it.issuer.accountId == accountId }
            ?: throw NotFoundException(Errors.ERROR_ISSUERS_NOT_FOUND, code = Errors.CODE_ISSUERS_NOT_FOUND)

    /**
     * The issuer that invoices [property] (INV-002): its own when set and not archived, else the
     * account's default. Null when the account has none.
     */
    suspend fun resolveForProperty(property: Property): Issuer? {
        property.issuerId?.let { id ->
            issuersRepository
                .get(id)
                ?.issuer
                ?.takeIf { !it.isArchived && it.accountId == property.accountId }
                ?.let { return it }
        }
        return issuersRepository.getDefault(property.accountId)
    }

    /** Checks [issuerId] can be assigned to a property of [accountId] (INV-002). */
    suspend fun requireAssignable(
        accountId: Uuid,
        issuerId: Uuid,
    ) {
        val issuer = issuersRepository.get(issuerId)?.issuer
        if (issuer == null || issuer.accountId != accountId || issuer.isArchived) {
            throw BadParamRequestException(Errors.ERROR_PROPERTIES_INVALID_ISSUER, code = Errors.CODE_PROPERTIES_INVALID_ISSUER)
        }
    }

    suspend fun create(
        accountId: Uuid,
        request: IssuerRequest,
    ): ApiIssuer {
        val country = country(request.country)
        val place = place(country, request.provinceId, request.cityId, request.city, request.province)
        val now = OffsetDateTime.now(ZoneOffset.UTC)
        val issuer =
            validated(
                Issuer(
                    id = Uuid.random(),
                    accountId = accountId,
                    type = IssuerType.fromTaxId(normalizeTaxId(request.taxId)),
                    legalName = request.legalName,
                    taxId = request.taxId,
                    vatNumber = request.vatNumber,
                    address = request.address,
                    postalCode = request.postalCode,
                    city = place.city,
                    province = place.province,
                    provinceId = place.provinceId,
                    cityId = place.cityId,
                    countryId = country.id,
                    taxRegime = TaxRegime.Iva,
                    email = request.email,
                    phone = request.phone,
                    footerText = request.footerText,
                    isDefault = false,
                    archivedAt = null,
                    createdAt = now,
                    updatedAt = now,
                ),
            )
        val created = issuersRepository.create(issuer, makeDefault = request.isDefault == true)
        return get(accountId, created.id)
    }

    suspend fun patch(
        accountId: Uuid,
        id: Uuid,
        patch: IssuerPatch,
    ): ApiIssuer {
        val current = require(accountId, id)
        val issuer = current.issuer

        fun String?.orKeep(value: String?): String? = if (this == null) value else this.ifBlank { null }

        val newTaxId = patch.taxId?.let { normalizeTaxId(it) }
        if (newTaxId != null && newTaxId != issuer.taxId && current.invoiceCount > 0) {
            throw ConflictException(Errors.ERROR_ISSUERS_TAX_ID_LOCKED, code = Errors.CODE_ISSUERS_TAX_ID_LOCKED)
        }
        // Checked before writing anything: archiving the default may need the owner to pick another.
        val archiving = patch.archived == true && !issuer.isArchived
        val successor = if (archiving) successorIfDefault(issuer) else null
        if (patch.isDefault == true && !issuer.isDefault && (archiving || (issuer.isArchived && patch.archived != false))) {
            throw ConflictException(Errors.ERROR_ISSUERS_ARCHIVED, code = Errors.CODE_ISSUERS_ARCHIVED)
        }
        val addressChanged =
            listOf(patch.country, patch.city, patch.province, patch.provinceId, patch.cityId).any { it != null }
        val place =
            if (!addressChanged) {
                null
            } else {
                val country = patch.country?.let { country(it) } ?: requireNotNull(geoRepository.getCountryById(issuer.countryId))
                place(
                    country,
                    patch.provinceId ?: issuer.provinceId,
                    patch.cityId ?: issuer.cityId,
                    patch.city ?: issuer.city,
                    patch.province.orKeep(issuer.province),
                )
            }
        val updated =
            validated(
                issuer.copy(
                    type = IssuerType.fromTaxId(newTaxId ?: issuer.taxId),
                    legalName = patch.legalName ?: issuer.legalName,
                    taxId = newTaxId ?: issuer.taxId,
                    vatNumber = patch.vatNumber.orKeep(issuer.vatNumber),
                    address = patch.address ?: issuer.address,
                    postalCode = patch.postalCode ?: issuer.postalCode,
                    city = place?.city ?: issuer.city,
                    province = if (place != null) place.province else issuer.province,
                    provinceId = if (place != null) place.provinceId else issuer.provinceId,
                    cityId = if (place != null) place.cityId else issuer.cityId,
                    countryId = place?.countryId ?: issuer.countryId,
                    email = patch.email.orKeep(issuer.email),
                    phone = patch.phone.orKeep(issuer.phone),
                    footerText = patch.footerText.orKeep(issuer.footerText),
                ),
            )
        issuersRepository.update(updated)

        if (archiving) issuersRepository.archive(issuer, newDefaultId = successor)
        if (patch.archived == false && issuer.isArchived) issuersRepository.unarchive(issuer.id)
        if (patch.isDefault == true && !issuer.isDefault) issuersRepository.makeDefault(accountId, issuer.id)
        return get(accountId, id)
    }

    /** Deletes an issuer without invoices (INV-001); with invoices it can only be archived. */
    suspend fun delete(
        accountId: Uuid,
        id: Uuid,
    ) {
        val current = require(accountId, id)
        if (current.invoiceCount > 0) {
            throw ConflictException(Errors.ERROR_ISSUERS_HAS_INVOICES, code = Errors.CODE_ISSUERS_HAS_INVOICES)
        }
        issuersRepository.delete(current.issuer, newDefaultId = successorIfDefault(current.issuer))
    }

    /**
     * When [issuer] is the default and goes away, the only other active issuer takes over. With
     * several left, the owner must choose first (409 issuers.default_required); with none left, the
     * account simply has no default.
     */
    private suspend fun successorIfDefault(issuer: Issuer): Uuid? {
        if (!issuer.isDefault) return null
        val others = issuersRepository.list(issuer.accountId, includeArchived = false).filter { it.issuer.id != issuer.id }
        return when (others.size) {
            0 -> null
            1 -> others.single().issuer.id
            else -> throw ConflictException(Errors.ERROR_ISSUERS_DEFAULT_REQUIRED, code = Errors.CODE_ISSUERS_DEFAULT_REQUIRED)
        }
    }

    private suspend fun toApi(issuers: List<IssuerWithStats>): List<ApiIssuer> {
        val countries =
            geoRepository.getCountriesByIds(issuers.map { it.issuer.countryId }.toSet())
        return issuers.map {
            ApiIssuer.from(
                it,
                countries,
                InvoiceBuilder.issuerWarnings(it.issuer),
            )
        }
    }

    /** The city and province of an address: from the geo tables in Spain, as given elsewhere. */
    private data class Place(
        val countryId: Uuid,
        val city: String,
        val province: String?,
        val provinceId: Uuid?,
        val cityId: Uuid?,
    )

    private suspend fun place(
        country: Country,
        provinceId: Uuid?,
        cityId: Uuid?,
        city: String?,
        province: String?,
    ): Place {
        if (country.alpha2 != SPAIN) return Place(country.id, city.orEmpty(), province, null, null)
        if (provinceId == null || cityId == null) {
            throw BadParamRequestException(Errors.ERROR_ISSUERS_CITY_REQUIRED, code = Errors.CODE_ISSUERS_CITY_REQUIRED)
        }
        val municipality = geoRepository.getCityById(cityId)
        val provinceRow = geoRepository.getProvincesByIds(setOf(provinceId))[provinceId]
        if (municipality == null || provinceRow == null || municipality.provinceId != provinceId) {
            throw BadParamRequestException(Errors.ERROR_ISSUERS_UNKNOWN_CITY, code = Errors.CODE_ISSUERS_UNKNOWN_CITY)
        }
        return Place(country.id, municipality.name, provinceRow.name, provinceId, cityId)
    }

    private suspend fun country(alpha2: String): Country =
        alpha2.trim().takeIf { it.length == 2 }?.let { geoRepository.getCountryByAlpha2(it.uppercase()) }
            ?: throw BadParamRequestException(Errors.ERROR_ISSUERS_UNKNOWN_COUNTRY, code = Errors.CODE_ISSUERS_UNKNOWN_COUNTRY)

    private fun normalizeTaxId(value: String): String = normalizeSpanishTaxId(value).replace(".", "")

    /** Trims, normalizes the tax IDs and checks the lengths (the database checks them too). */
    private fun validated(issuer: Issuer): Issuer {
        fun invalid(message: String): Nothing = throw BadParamRequestException(message, code = Errors.CODE_ISSUERS_INVALID)

        fun String.required(
            field: String,
            max: Int,
        ): String = trim().also { if (it.isEmpty() || it.length > max) invalid("$field is required (at most $max characters)") }

        fun String?.optional(
            field: String,
            max: Int,
        ): String? = this?.trim()?.ifEmpty { null }?.also { if (it.length > max) invalid(Errors.ERROR_FIELD_TOO_LONG.format(field, max)) }

        val email = issuer.email.optional("email", 200)
        if (email != null && !EMAIL.matches(email)) invalid("email is not a valid address")
        return issuer.copy(
            legalName = issuer.legalName.required("legal_name", 200),
            taxId = normalizeTaxId(issuer.taxId).required("tax_id", 30),
            vatNumber = issuer.vatNumber?.let { normalizeTaxId(it) }.optional("vat_number", 30),
            address = issuer.address.required("address", 300),
            postalCode = issuer.postalCode.required("postal_code", 20),
            city = issuer.city.required("city", 100),
            province = issuer.province.optional("province", 100),
            email = email,
            phone = issuer.phone.optional("phone", 50),
            footerText = issuer.footerText.optional("footer_text", 500),
        )
    }

    private companion object {
        const val SPAIN = "ES"
        val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
    }
}
