package eu.kasify.routes
import eu.kasify.authenticatedAndRateLimited
import eu.kasify.db.BookingAccessCodesRepository
import eu.kasify.db.BookingsRepository
import eu.kasify.db.GuestsRepository
import eu.kasify.db.InvoicesRepository
import eu.kasify.db.PropertiesRepository
import eu.kasify.db.SesCommunicationsRepository
import eu.kasify.db.TasksRepository
import eu.kasify.db.model.PropertyAccessLevel
import eu.kasify.model.Property
import eu.kasify.model.api.Booking
import eu.kasify.model.api.BookingCharges
import eu.kasify.model.api.InvoiceSummary
import eu.kasify.model.api.SecuritySerializer
import eu.kasify.model.api.requests.BookingData
import eu.kasify.model.api.requests.BookingsFilters
import eu.kasify.model.api.responses.BookingsResponse
import eu.kasify.model.api.toVisibility
import eu.kasify.routes.exceptions.ConflictException
import eu.kasify.routes.exceptions.InternalServerException
import eu.kasify.routes.exceptions.NotFoundException
import eu.kasify.routes.extensions.getBookingsFilters
import eu.kasify.routes.extensions.getPageableWithLimit
import eu.kasify.routes.extensions.getPathBooking
import eu.kasify.routes.extensions.getPathProperty
import eu.kasify.routes.extensions.getProperty
import eu.kasify.security.getKasifyUser
import eu.kasify.services.AuthorizationService
import eu.kasify.services.BookingCancellationService
import eu.kasify.services.BookingChargesService
import eu.kasify.services.BookingService
import eu.kasify.services.GuestHydrationService
import eu.kasify.services.SmartlocksService
import eu.kasify.utils.createLocalTimeUtc
import eu.kasify.versionedRouting
import io.github.oshai.kotlinlogging.KotlinLogging
import io.ktor.http.HttpStatusCode
import io.ktor.openapi.jsonSchema
import io.ktor.server.application.Application
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.describe
import io.ktor.server.routing.patch
import io.ktor.server.routing.post
import io.ktor.utils.io.ExperimentalKtorApi
import io.perracodex.exposed.pagination.Pageable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.koin.ktor.ext.inject
import eu.kasify.model.Booking as DbBooking

@OptIn(ExperimentalKtorApi::class)
fun Application.configureBookingsRouting() {
    val service by inject<BookingsRepository>()
    val bookingService by inject<BookingService>()
    val authorizationService by inject<AuthorizationService>()
    val propertiesService by inject<PropertiesRepository>()
    val bookingAccessCodesRepository by inject<BookingAccessCodesRepository>()
    val guestsRepository by inject<GuestsRepository>()
    val communicationsRepository by inject<SesCommunicationsRepository>()
    val guestHydrationService by inject<GuestHydrationService>()
    val tasksRepository by inject<TasksRepository>()
    val smartlocksService by inject<SmartlocksService>()
    val bookingCancellationService by inject<BookingCancellationService>()
    val chargesService by inject<BookingChargesService>()
    val invoicesRepository by inject<InvoicesRepository>()
    val logger = KotlinLogging.logger {}

    // Full charges (lines, tax summary, warnings) of one booking.
    suspend fun fullCharges(bookingId: kotlin.uuid.Uuid): BookingCharges? = chargesService.get(bookingId)?.let { BookingCharges.from(it.charges, it.warnings) }

    // Charges headers of the bookings the caller owns, in one query (owner-only field).
    suspend fun chargeHeaders(bookingIds: List<kotlin.uuid.Uuid>): Map<kotlin.uuid.Uuid, BookingCharges> = chargesService.getHeaders(bookingIds).mapValues { BookingCharges.from(it.value, includeLines = false) }

    // The booking's invoices (owner-only field).
    suspend fun invoicesOf(bookingId: kotlin.uuid.Uuid): List<InvoiceSummary> = invoicesRepository.listHeadersForBookings(listOf(bookingId))[bookingId].orEmpty().map { InvoiceSummary.from(it) }

    suspend fun ownerBooking(
        booking: DbBooking,
        property: Property,
    ): Booking =
        Booking.from(
            booking,
            property,
            bookingAccessCodesRepository.getByBookingId(booking.id),
            guestHydrationService.hydrate(guestsRepository.getAllGuestsByBooking(booking.id)),
            tasksRepository.getCleaningTaskByBookingId(booking.id),
            sesCommunications = communicationsRepository.listByBooking(booking.id),
            role = "owner",
            syncedByChannel = bookingService.isSyncedByChannel(booking),
            charges = fullCharges(booking.id),
            invoices = invoicesOf(booking.id),
        )

    versionedRouting {
        authenticatedAndRateLimited {
            get("/properties/{id}/bookings/current") {
                val user = call.getKasifyUser()
                val property = call.getPathProperty(propertiesService)

                val access = authorizationService.getAccess(user, property)
                if (!access.hasAccess) {
                    throw eu.kasify.routes.exceptions
                        .ForbiddenException("Access to property denied.")
                }
                if (access.accessLevel == PropertyAccessLevel.Contractor) {
                    throw eu.kasify.routes.exceptions
                        .ForbiddenException("Booking access denied.")
                }

                val currentBooking =
                    service.getCurrentBooking(property.id)
                        ?: throw NotFoundException(
                            "No current booking found for this property",
                            code = "booking.no_current",
                        )

                val apiBooking = Booking.from(currentBooking, property, role = access.role)
                call.respond(SecuritySerializer.serialize(apiBooking, access))
            }.describe {
                tag("Bookings")
                summary = "Get current booking"
                parameters {
                    path("id") { description = "Property id" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The currently ongoing booking for the property"
                        schema = jsonSchema<Booking>()
                    }
                    HttpStatusCode.Forbidden {
                        description = "Caller lacks access to the property, or is a contractor"
                    }
                    HttpStatusCode.NotFound {
                        description = "No current booking. Returns `booking.no_current`"
                    }
                }
            }

            get("/bookings") {
                val user = call.getKasifyUser()
                val pageable: Pageable = call.getPageableWithLimit()
                val filters: BookingsFilters = call.getBookingsFilters()

                val bookings = service.getBookingsForUser(user, filters, pageable)

                val propertyIds = bookings.content.map { it.propertyId }.distinct()
                val accessByProperty = authorizationService.getAccessForProperties(user, propertyIds)
                val commsByBooking =
                    communicationsRepository.listByBookings(bookings.content.map { it.id })
                val chargesByBooking =
                    chargeHeaders(
                        bookings.content
                            .filter { accessByProperty[it.propertyId]?.isAccountMember == true }
                            .map { it.id },
                    )

                val serializedBookings =
                    JsonArray(
                        bookings.content.mapNotNull { dbBooking ->
                            val access = accessByProperty[dbBooking.propertyId] ?: return@mapNotNull null
                            val apiBooking =
                                Booking.from(
                                    dbBooking,
                                    role = access.role,
                                    sesCommunications = commsByBooking[dbBooking.id],
                                    charges = chargesByBooking[dbBooking.id],
                                )
                            SecuritySerializer.serialize(apiBooking, access)
                        },
                    )

                call.respond(
                    buildJsonObject {
                        put("bookings", serializedBookings)
                        put("page", JsonPrimitive(bookings.details.pageIndex ?: 0))
                        put("size", JsonPrimitive(bookings.details.elementsPerPage ?: 0))
                        put("total", JsonPrimitive(bookings.details.totalElements ?: 0))
                    },
                )
            }.describe {
                tag("Bookings")
                summary = "List bookings"
                parameters {
                    query("page") { description = "Zero-based page index (default 0)" }
                    query("size") { description = "Page size (max 100)" }
                    query("from") { description = "Only stays that end on or after this date (ISO-8601): stays overlapping [from, to]" }
                    query("to") { description = "Only stays that start on or before this date (ISO-8601): stays overlapping [from, to]" }
                    query("status") { description = "Only bookings with this status: `confirmed` or `cancelled`" }
                    query("checkout_before") { description = "Only stays whose check-out date is before this date (ISO-8601, exclusive)" }
                    query("property_id") { description = "Restrict to a single property" }
                    query("channel") { description = "Filter by booking channel" }
                    query("query") { description = "Free-text search across guest fields and notes" }
                    query("sort_descending") { description = "Newest check-in first when true (default: oldest first)" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "Paginated bookings across accessible properties"
                        schema = jsonSchema<BookingsResponse>()
                    }
                    HttpStatusCode.Unauthorized { description = "The request is not authenticated" }
                }
            }

            get("/properties/{id}/bookings") {
                val user = call.getKasifyUser()
                val property = call.getPathProperty(propertiesService)
                val pageable: Pageable = call.getPageableWithLimit()
                val filters: BookingsFilters = call.getBookingsFilters()

                val access = authorizationService.getAccess(user, property)
                if (!access.hasAccess) {
                    throw eu.kasify.routes.exceptions
                        .ForbiddenException("Access to property denied.")
                }
                if (access.accessLevel == PropertyAccessLevel.Contractor) {
                    throw eu.kasify.routes.exceptions
                        .ForbiddenException("Booking access denied.")
                }

                val bookings = service.getBookingsByProperty(property.id, access.toVisibility(), filters, pageable)
                val chargesByBooking =
                    if (access.isAccountMember) chargeHeaders(bookings.content.map { it.id }) else emptyMap()
                val apiBookings =
                    bookings.content.map { Booking.from(it, role = access.role, charges = chargesByBooking[it.id]) }
                val serializedBookings = SecuritySerializer.serialize(apiBookings, access)

                call.respond(
                    buildJsonObject {
                        put("bookings", serializedBookings)
                        put("page", JsonPrimitive(bookings.details.pageIndex ?: 0))
                        put("size", JsonPrimitive(bookings.details.elementsPerPage ?: 0))
                        put("total", JsonPrimitive(bookings.details.totalElements ?: 0))
                    },
                )
            }.describe {
                tag("Bookings")
                summary = "List property bookings"
                parameters {
                    path("id") { description = "Property id" }
                    query("page") { description = "Zero-based page index (default 0)" }
                    query("size") { description = "Page size (max 100)" }
                    query("from") { description = "Only stays that end on or after this date (ISO-8601): stays overlapping [from, to]" }
                    query("to") { description = "Only stays that start on or before this date (ISO-8601): stays overlapping [from, to]" }
                    query("status") { description = "Only bookings with this status: `confirmed` or `cancelled`" }
                    query("checkout_before") { description = "Only stays whose check-out date is before this date (ISO-8601, exclusive)" }
                    query("channel") { description = "Filter by booking channel" }
                    query("query") { description = "Free-text search across guest fields and notes" }
                    query("sort_descending") { description = "Newest check-in first when true (default: oldest first)" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "Paginated bookings for the property"
                        schema = jsonSchema<BookingsResponse>()
                    }
                    HttpStatusCode.Forbidden {
                        description = "Caller lacks access to the property, or is a contractor"
                    }
                }
            }

            post("/properties/{id}/bookings") {
                val user = call.getKasifyUser()
                val property = call.getPathProperty(propertiesService)

                // Only owners can create bookings
                authorizationService.requireOwner(user, property)

                // Validation plugin handles all validation including required dates
                val bookingRequest = call.receive<BookingData>()
                require(bookingRequest.from != null) { "Check-in date (from) is required" }
                require(bookingRequest.to != null) { "Check-out date (to) is required" }

                // Dates are already validated in the model, so it's safe to force with !!
                val existingBookings = service.count(property.id, bookingRequest.from, bookingRequest.to)
                if (existingBookings > 0) {
                    throw ConflictException(Errors.ERROR_BOOKING_DATES_CONFLICT, code = "booking.dates_conflict")
                }

                val result = bookingService.createBookingWithCleaningTask(bookingRequest, property.id)
                call.respond(Booking.from(result, property, role = "owner"))
            }.describe {
                tag("Bookings")
                summary = "Create booking"
                parameters {
                    path("id") { description = "Property id" }
                }
                requestBody {
                    description = "Booking data. `from` and `to` are required."
                    required = true
                    schema = jsonSchema<BookingData>()
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The created booking"
                        schema = jsonSchema<Booking>()
                    }
                    HttpStatusCode.BadRequest {
                        description = "Missing or invalid fields (e.g. `from` or `to` not supplied)"
                    }
                    HttpStatusCode.Forbidden {
                        description = "Caller is not the property owner"
                    }
                    HttpStatusCode.Conflict {
                        description =
                            "Overlapping booking exists (code: booking.dates_conflict), or an owner " +
                            "stay is sent with a payment type other than `none` " +
                            "(code: booking.owner_stay_has_no_payment)"
                    }
                }
            }

            get("/bookings/{id}") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(service)
                val property = call.getProperty(propertiesService, booking.propertyId)

                val access = authorizationService.getAccess(user, property)
                if (!access.hasAccess) {
                    throw eu.kasify.routes.exceptions
                        .ForbiddenException("Access to property denied.")
                }
                if (access.accessLevel == PropertyAccessLevel.Contractor) {
                    throw eu.kasify.routes.exceptions
                        .ForbiddenException("Booking access denied.")
                }

                val accessCodes = bookingAccessCodesRepository.getByBookingId(booking.id)
                val guests = guestsRepository.getAllGuestsByBooking(booking.id)
                val apiGuests = guestHydrationService.hydrate(guests)
                val cleaningTask =
                    tasksRepository
                        .getCleaningTaskByBookingId(booking.id)
                        ?.takeIf { authorizationService.canSeeCleaningTask(access, user.userId, it.assignedTo) }
                val sesCommunications = communicationsRepository.listByBooking(booking.id)
                val apiBooking =
                    Booking.from(
                        booking,
                        property,
                        accessCodes,
                        apiGuests,
                        cleaningTask,
                        sesCommunications = sesCommunications,
                        role = access.role,
                        syncedByChannel = bookingService.isSyncedByChannel(booking),
                        charges = if (access.isAccountMember) fullCharges(booking.id) else null,
                        invoices = if (access.isAccountMember) invoicesOf(booking.id) else null,
                    )
                call.respond(SecuritySerializer.serialize(apiBooking, access))
            }.describe {
                tag("Bookings")
                summary = "Get booking"
                parameters {
                    path("id") { description = "Booking id" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The booking, including access codes, guests, and cleaning task when visible"
                        schema = jsonSchema<Booking>()
                    }
                    HttpStatusCode.Forbidden {
                        description = "Caller lacks access to the property, or is a contractor"
                    }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                }
            }

            post("/bookings/{id}/cancel") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(service)
                val property = call.getProperty(propertiesService, booking.propertyId)

                // Only owners can cancel bookings
                authorizationService.requireOwner(user, property)

                bookingCancellationService.cancelByOwner(booking, property)

                val cancelledBooking =
                    service.getBooking(booking.id)
                        ?: throw InternalServerException("Failed to retrieve cancelled booking")
                call.respond(ownerBooking(cancelledBooking, property))
            }.describe {
                tag("Bookings")
                summary = "Cancel booking"
                description =
                    "Cancels a booking that isn't synced from its channel, along with its pending tasks and access codes. " +
                    "Codes the smart-lock provider couldn't revoke are still listed in `access_codes`."
                parameters {
                    path("id") { description = "Booking id" }
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The cancelled booking"
                        schema = jsonSchema<Booking>()
                    }
                    HttpStatusCode.Forbidden {
                        description = "Caller is not the property owner"
                    }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                    HttpStatusCode.Conflict {
                        description =
                            "The booking is synced from its channel (code: booking.managed_by_channel), is already " +
                            "cancelled (code: booking.already_cancelled) or its stay has ended (code: booking.already_completed)"
                    }
                }
            }

            patch("/bookings/{id}") {
                val user = call.getKasifyUser()
                val booking = call.getPathBooking(service)
                val bookingRequest = call.receive<BookingData>()
                val property = call.getProperty(propertiesService, booking.propertyId)

                // Only owners can modify bookings
                authorizationService.requireOwner(user, property)

                bookingService.updateBooking(booking.id, bookingRequest)

                val updatedBooking =
                    service.getBooking(booking.id)
                        ?: throw InternalServerException("Failed to retrieve updated booking")

                val datesChanged =
                    bookingRequest.from != null ||
                        bookingRequest.to != null ||
                        bookingRequest.checkinTime != null ||
                        bookingRequest.checkoutTime != null
                // The stay length and the default tax point date follow the dates (CHG-007).
                if (updatedBooking.from != booking.from || updatedBooking.to != booking.to) {
                    chargesService.recalculateAfterDateChange(updatedBooking.id)
                }

                if (datesChanged) {
                    try {
                        val fromUtc = createLocalTimeUtc(updatedBooking.from, updatedBooking.checkinTime, property.tzone)
                        val toUtc = createLocalTimeUtc(updatedBooking.to, updatedBooking.checkoutTime, property.tzone)
                        smartlocksService.updateAccessCodeDatesForBooking(
                            bookingId = updatedBooking.id,
                            accountId = property.accountId,
                            fromUtc = fromUtc,
                            toUtc = toUtc,
                        )
                    } catch (e: Exception) {
                        logger.error(e) { "Failed to propagate booking ${updatedBooking.id} date change to smart-lock access codes" }
                    }
                }

                call.respond(ownerBooking(updatedBooking, property))
            }.describe {
                tag("Bookings")
                summary = "Update booking"
                parameters {
                    path("id") { description = "Booking id" }
                }
                requestBody {
                    description = "Fields to update on the booking. All fields are optional."
                    required = true
                    schema = jsonSchema<BookingData>()
                }
                responses {
                    HttpStatusCode.OK {
                        description = "The updated booking"
                        schema = jsonSchema<Booking>()
                    }
                    HttpStatusCode.Forbidden {
                        description = "Caller is not the property owner"
                    }
                    HttpStatusCode.NotFound { description = "Booking not found" }
                    HttpStatusCode.Conflict {
                        description =
                            "Guest counts cannot be modified after the SES report has been " +
                            "submitted (code: booking.ses_already_submitted), or the request changes " +
                            "the dates, status, channel or channel id of a booking synced from its " +
                            "channel (code: booking.managed_by_channel), or the status of any other " +
                            "booking (code: booking.status_not_editable), or the channel changes to or " +
                            "from `Owner` (code: booking.owner_stay_not_convertible), or an owner stay's " +
                            "payment type is set to anything other than `none` " +
                            "(code: booking.owner_stay_has_no_payment)"
                    }
                }
            }
        }
    }
}
