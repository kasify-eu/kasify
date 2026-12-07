package eu.kasify.db.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.Table
import org.postgresql.util.PGobject
import kotlin.enums.EnumEntries

/**
 * An enum persisted in a Postgres enum type by its snake_case [dbValue], which is also its JSON
 * value. [PGEnum] can't be used for these because it lowercases the enum name, which would mangle
 * multi-word values such as `stay_cleaning`.
 */
interface DbValueEnum {
    val dbValue: String
}

fun <T> EnumEntries<T>.fromDbValue(value: String): T where T : Enum<T>, T : DbValueEnum =
    find { it.dbValue == value }
        ?: throw IllegalArgumentException("Invalid ${first()::class.simpleName}: $value")

/** A column of the Postgres enum type [sqlType] holding [entries] by their [DbValueEnum.dbValue]. */
fun <T> Table.dbValueEnumeration(
    name: String,
    sqlType: String,
    entries: EnumEntries<T>,
): Column<T> where T : Enum<T>, T : DbValueEnum =
    customEnumeration(
        name = name,
        sql = sqlType,
        fromDb = { entries.fromDbValue(it as String) },
        toDb = {
            PGobject().apply {
                type = sqlType
                value = it.dbValue
            }
        },
    )

/** Serializes a [DbValueEnum] as its [DbValueEnum.dbValue]. */
abstract class DbValueEnumSerializer<T>(
    private val serialName: String,
    private val entries: EnumEntries<T>,
) : KSerializer<T> where T : Enum<T>, T : DbValueEnum {
    override val descriptor = PrimitiveSerialDescriptor(serialName, PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): T {
        val value = decoder.decodeString()
        return entries.find { it.dbValue == value }
            ?: throw IllegalArgumentException("Invalid $serialName: $value")
    }

    override fun serialize(
        encoder: Encoder,
        value: T,
    ) {
        encoder.encodeString(value.dbValue)
    }
}

/** Tax system a rate belongs to (`tax_regime`). */
@Serializable(with = TaxRegimeSerializer::class)
enum class TaxRegime(
    override val dbValue: String,
) : DbValueEnum {
    /** Spanish VAT (peninsula and Balearic Islands). */
    Iva("iva"),

    /** Canary Islands general indirect tax. */
    Igic("igic"),

    /** Ceuta and Melilla tax on production, services and imports. */
    Ipsi("ipsi"),

    /** Generic VAT, for other countries. */
    Vat("vat"),
}

object TaxRegimeSerializer : DbValueEnumSerializer<TaxRegime>("TaxRegime", TaxRegime.entries)

/**
 * What is sold, for tax purposes (`tax_category`). Categories say what, never how much: the
 * percentage comes from `tax_rates` for the property's country, region and date.
 */
@Serializable(with = TaxCategorySerializer::class)
enum class TaxCategory(
    override val dbValue: String,
) : DbValueEnum {
    /** Accommodation and its accessory services: the nights, mid-stay cleanings, tourist tax, cot. */
    AccommodationAndServices("accommodation_and_services"),

    /** Breakfast, meals, welcome basket. */
    FoodAndBeverage("food_and_beverage"),

    /** Airport or station transfers. */
    PassengerTransport("passenger_transport"),

    /** General rate: bikes, parking, activities. */
    Standard("standard"),
}

object TaxCategorySerializer : DbValueEnumSerializer<TaxCategory>("TaxCategory", TaxCategory.entries)

@Serializable(with = TaxTreatmentSerializer::class)
enum class TaxTreatment(
    override val dbValue: String,
) : DbValueEnum {
    Taxable("taxable"),
    Exempt("exempt"),
}

object TaxTreatmentSerializer : DbValueEnumSerializer<TaxTreatment>("TaxTreatment", TaxTreatment.entries)

@Serializable(with = TaxExemptionReasonSerializer::class)
enum class TaxExemptionReason(
    override val dbValue: String,
) : DbValueEnum {
    /** Stay of more than 30 nights without hotel services. */
    LongStay("long_stay"),

    /** Tax point before tourist rentals became taxable (RDL 29/2026, 2026-12-01). */
    BeforeReform("before_reform"),

    /** The guest's habitual residence. */
    HabitualResidence("habitual_residence"),
    Other("other"),
}

object TaxExemptionReasonSerializer :
    DbValueEnumSerializer<TaxExemptionReason>("TaxExemptionReason", TaxExemptionReason.entries)

/** What a charge line is within the booking (`booking_line_type`). */
@Serializable(with = BookingLineTypeSerializer::class)
enum class BookingLineType(
    override val dbValue: String,
) : DbValueEnum {
    /** The nights of the stay, final cleaning included. Exactly one per booking. */
    Stay("stay"),

    /** A cleaning during the stay, charged separately. May repeat. */
    StayCleaning("stay_cleaning"),

    /** The tourist tax. Part of the accommodation's tax base (DGT V5153-26). At most one. */
    TouristTax("tourist_tax"),

    /** Any other service (bikes, breakfast, transfer…). May repeat. */
    Extra("extra"),
    ;

    /** Category used when the line doesn't choose one. */
    val defaultCategory: TaxCategory
        get() =
            when (this) {
                Stay, StayCleaning, TouristTax -> TaxCategory.AccommodationAndServices
                Extra -> TaxCategory.Standard
            }

    /** The stay and the tourist tax always use [defaultCategory]; the owner can't choose another. */
    val hasFixedCategory: Boolean
        get() = this == Stay || this == TouristTax

    /** Lines that follow the accommodation's exemptions (long stay, before the reform). */
    val followsAccommodation: Boolean
        get() = this != Extra
}

object BookingLineTypeSerializer : DbValueEnumSerializer<BookingLineType>("BookingLineType", BookingLineType.entries)
