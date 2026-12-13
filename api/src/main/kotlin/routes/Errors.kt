package eu.kasify.routes

object Errors {
    // Access codes
    const val ERROR_ACCESS_CODES_ALREADY_EXIST_IN_BOOKING = "Access codes already exist for this booking."
    const val ERROR_BOOKING_ALREADY_COMPLETED = "Cannot create access codes for a completed booking"

    // Resource not found
    const val ERROR_PROPERTY_NOT_FOUND = "Property not found"
    const val ERROR_BOOKING_NOT_FOUND = "Booking not found"
    const val ERROR_SMARTLOCK_NOT_FOUND = "Smartlock not found"
    const val ERROR_INTEGRATION_NOT_FOUND = "Integration not found"

    // Invalid ID format
    const val ERROR_INVALID_PROPERTY_ID_FORMAT = "Property ID has an incorrect format"
    const val ERROR_INVALID_BOOKING_ID_FORMAT = "Booking ID has an incorrect format"
    const val ERROR_INVALID_SMARTLOCK_ID_FORMAT = "Smartlock ID has an incorrect format"

    // Integration configuration
    const val ERROR_SMARTLOCKS_NOT_CONFIGURED = "Smart locks not configured"
    const val ERROR_NUKI_NOT_CONFIGURED = "Nuki integration not found"
    const val ERROR_UNIFI_NOT_CONFIGURED = "Unifi integration not found"
    const val ERROR_UNIFI_ALREADY_CONFIGURED = "Unifi already configured"

    // Validation
    const val ERROR_GUEST_NAME_NOT_CONFIGURED = "Guest name not configured"

    // Conflicts
    const val ERROR_SMARTLOCK_ALREADY_ASSIGNED = "This smart lock is already assigned to a property"
    const val ERROR_BOOKING_DATES_CONFLICT = "A booking already exists for the specified dates"

    // Bookings — the channel owns the dates, status and channel ids of the bookings it syncs (BOOK-003).
    const val CODE_BOOKING_MANAGED_BY_CHANNEL = "booking.managed_by_channel"
    const val ERROR_BOOKING_MANAGED_BY_CHANNEL =
        "Dates, status and channel of a synced booking can only be changed in its channel"
    const val CODE_BOOKING_STATUS_NOT_EDITABLE = "booking.status_not_editable"
    const val CODE_BOOKING_OWNER_STAY_HAS_NO_PAYMENT = "booking.owner_stay_has_no_payment"
    const val ERROR_BOOKING_OWNER_STAY_HAS_NO_PAYMENT = "An owner stay has no cost; its payment type is always 'none'"
    const val CODE_BOOKING_OWNER_STAY_NOT_CONVERTIBLE = "booking.owner_stay_not_convertible"
    const val ERROR_BOOKING_OWNER_STAY_NOT_CONVERTIBLE =
        "A booking can't be turned into an owner stay or back; cancel it and create a new one"
    const val ERROR_BOOKING_STATUS_NOT_EDITABLE = "The booking status can't be edited; use the cancel endpoint to cancel it"

    // Bookings — cancellation by the owner (BOOK-004).
    const val CODE_BOOKING_ALREADY_CANCELLED = "booking.already_cancelled"
    const val ERROR_BOOKING_ALREADY_CANCELLED = "Booking is already cancelled"
    const val CODE_BOOKING_ALREADY_COMPLETED = "booking.already_completed"
    const val ERROR_BOOKING_CANCEL_ALREADY_ENDED = "A stay that has already ended can't be cancelled"

    // Checkin — codes (returned to the frontend for translated error display)
    const val CODE_CHECKIN_CLOSED = "checkin.closed"
    const val CODE_CHECKIN_BOOKING_FULL = "checkin.booking_full"
    const val CODE_CHECKIN_DUPLICATE_DOCUMENT = "checkin.duplicate_document"
    const val CODE_CHECKIN_REGISTRATION_FAILED = "checkin.registration_failed"
    const val CODE_CHECKIN_RELATIONSHIP_REQUIRED = "checkin.relationship_required"

    // Checkin — messages
    const val ERROR_CHECKIN_CLOSED = "Guest registration is closed for this booking"
    const val ERROR_CHECKIN_BOOKING_FULL = "All guests for this booking are already registered"
    const val ERROR_CHECKIN_DUPLICATE_DOCUMENT = "A guest with this document number is already registered for this booking"
    const val ERROR_CHECKIN_REGISTRATION_FAILED = "Failed to register guest"
    const val ERROR_CHECKIN_RELATIONSHIP_REQUIRED =
        "Relationship to the accompanying minor is required for adult guests when the booking includes minors"

    // Guests (owner-side management)
    const val CODE_GUEST_NOT_FOUND = "guest.not_found"
    const val ERROR_GUEST_NOT_FOUND = "Guest not found"

    // Guest data submitted to SES Hospedajes must be retained for 3 years (Spanish
    // law compliance), so editing or deleting it is blocked once the booking has been
    // submitted to the registry.
    const val CODE_GUEST_SES_LOCKED = "guest.ses_locked"
    const val ERROR_GUEST_SES_LOCKED =
        "This guest's data has been submitted to SES Hospedajes and cannot be edited or deleted."

    // Property — SES establishment code (returned to the frontend for translated error display).
    // The establishment code identifies one property; the arrendador code identifies the landlord
    // account. Entering the arrendador code as an establishment code is a common mix-up that SES
    // would reject later, so it is blocked at assignment time.
    const val CODE_PROPERTY_SES_CODE_MATCHES_ARRENDADOR = "property.establishment_code_matches_arrendador"
    const val ERROR_PROPERTY_SES_CODE_MATCHES_ARRENDADOR =
        "The establishment code cannot be the same as the SES arrendador code"

    // Property — default cleaner (returned to the frontend for translated error display).
    // A new default cleaner must be an owner (account member) or a crew member of the property.
    const val CODE_PROPERTY_DEFAULT_CLEANER_NOT_IN_PROPERTY = "property.default_cleaner_not_in_property"
    const val ERROR_PROPERTY_DEFAULT_CLEANER_NOT_IN_PROPERTY =
        "The default cleaner must be an owner or crew member of this property"

    // SES Hospedajes — credential verification (returned to the frontend for translated error display)
    const val CODE_SES_HOSPEDAJES_INVALID_CREDENTIALS = "ses_hospedajes.invalid_credentials"
    const val CODE_SES_HOSPEDAJES_VERIFICATION_FAILED = "ses_hospedajes.verification_failed"
    const val ERROR_SES_HOSPEDAJES_INVALID_CREDENTIALS = "SES Hospedajes rejected the provided credentials"
    const val ERROR_SES_HOSPEDAJES_VERIFICATION_FAILED = "Could not verify SES Hospedajes credentials"

    // SES Hospedajes — property config (SES does not recognize the property's establishment code;
    // the property is flagged and its auto-submissions pause — see SesPropertyConfigGuard)
    const val CODE_SES_HOSPEDAJES_PROPERTY_CONFIG_ERROR = "ses_hospedajes.property_config_error"
    const val ERROR_SES_HOSPEDAJES_PROPERTY_CONFIG_ERROR =
        "SES Hospedajes does not recognize the property's establishment code. Fix it on the integration's settings page."

    // SES Hospedajes — property↔integration assignment (one integration per property; strict).
    // A property participates in SES only when explicitly assigned to an integration; moving it
    // is two-step (clear the establishment code on the old integration first, which unassigns).
    const val CODE_SES_HOSPEDAJES_PROPERTY_ALREADY_CONFIGURED = "ses_hospedajes.property_already_configured"
    const val ERROR_SES_HOSPEDAJES_PROPERTY_ALREADY_CONFIGURED =
        "This property is already configured on another SES Hospedajes integration. Clear its establishment code there first."
    const val CODE_SES_HOSPEDAJES_INTEGRATION_REQUIRED = "ses_hospedajes.integration_required"
    const val ERROR_SES_HOSPEDAJES_INTEGRATION_REQUIRED =
        "Setting a SES establishment code requires the SES integration it belongs to (ses_integration_id)"
    const val CODE_SES_HOSPEDAJES_INTEGRATION_WITHOUT_CODE = "ses_hospedajes.integration_without_code"
    const val ERROR_SES_HOSPEDAJES_INTEGRATION_WITHOUT_CODE =
        "ses_integration_id is only accepted together with a non-blank ses_establishment_code"

    // SES Hospedajes — manual-submit eligibility (returned to the frontend for translated error display)
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_INTEGRATION = "ses_hospedajes.not_eligible.no_integration"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_PROPERTY_NOT_LINKED = "ses_hospedajes.not_eligible.property_not_linked"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_ESTABLISHMENT_CODE = "ses_hospedajes.not_eligible.no_establishment_code"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_CANCELLED = "ses_hospedajes.not_eligible.cancelled"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_OWNER_STAY = "ses_hospedajes.not_eligible.owner_stay"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_ALREADY_SUBMITTED = "ses_hospedajes.not_eligible.already_submitted"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_TERMINAL_STATE = "ses_hospedajes.not_eligible.terminal_state"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_ALREADY_HAS_LOTE = "ses_hospedajes.not_eligible.already_has_lote"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_CHECKIN_COMPLETED = "ses_hospedajes.not_eligible.no_checkin_completed"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_BEFORE_CHECKIN = "ses_hospedajes.not_eligible.before_checkin"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_GUESTS = "ses_hospedajes.not_eligible.no_guests"

    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_INTEGRATION = "No enabled SES Hospedajes integration for this account."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_PROPERTY_NOT_LINKED =
        "The property is not assigned to a SES Hospedajes integration. Configure it from the integration's settings page."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_ESTABLISHMENT_CODE = "Property has no SES establishment code configured."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_CANCELLED = "Booking is cancelled."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_OWNER_STAY = "Owner stays aren't reported to SES Hospedajes."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_ALREADY_SUBMITTED = "Booking has already been submitted to SES Hospedajes successfully."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_ALREADY_HAS_LOTE = "Booking already has an SES batch id; clear it before resubmitting."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_CHECKIN_COMPLETED = "Guest has not completed the digital check-in yet."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_BEFORE_CHECKIN = "Cannot submit to SES Hospedajes before the booking's check-in time."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_GUESTS = "No guests registered for this booking."

    // RH (Reserva de Hospedaje) is filed only for direct bookings, and only when the account opts in.
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_RH_NOT_DIRECT_BOOKING = "ses_hospedajes.not_eligible.rh_not_direct_booking"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_RH_DISABLED = "ses_hospedajes.not_eligible.rh_disabled"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_GUEST_NAME = "ses_hospedajes.not_eligible.no_guest_name"
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_CONTACT = "ses_hospedajes.not_eligible.no_contact"
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_RH_NOT_DIRECT_BOOKING =
        "Reserva de Hospedaje is only filed for direct bookings; other channels self-file it."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_RH_DISABLED =
        "Reserva de Hospedaje auto-filing is disabled for this account."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_GUEST_NAME =
        "Booking has no principal guest name to file the Reserva de Hospedaje."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_CONTACT =
        "Booking's principal guest has no phone or email; SES requires at least one for a Reserva de Hospedaje."

    // Anulación (cancel) eligibility.
    const val CODE_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_ACCEPTED_ALTA = "ses_hospedajes.not_eligible.no_accepted_alta"
    const val CODE_SES_HOSPEDAJES_ALREADY_CANCELLED = "ses_hospedajes.already_cancelled"
    const val CODE_SES_HOSPEDAJES_COMMUNICATION_NOT_FOUND = "ses_hospedajes.communication_not_found"
    const val ERROR_SES_HOSPEDAJES_COMMUNICATION_NOT_FOUND = "SES communication not found."
    const val ERROR_SES_HOSPEDAJES_NOT_ELIGIBLE_NO_ACCEPTED_ALTA =
        "There is no accepted SES communication to cancel for this booking."
    const val ERROR_SES_HOSPEDAJES_ALREADY_CANCELLED =
        "A cancellation for this SES communication is already in progress or completed."

    // Marketing (guest email opt-in / unsubscribe)
    const val CODE_MARKETING_UNSUBSCRIBE_NOT_FOUND = "marketing.unsubscribe_not_found"
    const val ERROR_MARKETING_UNSUBSCRIBE_NOT_FOUND = "No marketing subscription matches this unsubscribe link."

    // Telegram linking (returned to the frontend for translated error display)
    const val CODE_TELEGRAM_DISABLED = "telegram.disabled"
    const val CODE_TELEGRAM_ALREADY_LINKED = "telegram.already_linked"
    const val CODE_TELEGRAM_NOT_LINKED = "telegram.not_linked"
    const val ERROR_TELEGRAM_DISABLED = "Telegram notifications are not enabled."
    const val ERROR_TELEGRAM_ALREADY_LINKED = "Your Telegram account is already linked."
    const val ERROR_TELEGRAM_NOT_LINKED = "No Telegram account is linked."

    // Tasks (returned to the frontend for translated error display)
    // A task may only link a booking of its own property; an unknown booking id and another
    // property's booking get the same code so the response does not reveal which ids exist.
    const val CODE_TASK_BOOKING_NOT_IN_PROPERTY = "task.booking_not_in_property"
    const val ERROR_TASK_BOOKING_NOT_IN_PROPERTY = "The booking does not belong to this property"

    // A task may only be assigned to an owner (account member) or a crew member of its property.
    const val CODE_TASK_ASSIGNEE_NOT_IN_PROPERTY = "task.assignee_not_in_property"
    const val ERROR_TASK_ASSIGNEE_NOT_IN_PROPERTY =
        "The assignee must be an owner or crew member of this property"

    // Booking charges and VAT (CHG-*). Returned to the frontend for translated error display.
    const val CODE_BOOKING_CHARGES_STAY_LINE_REQUIRED = "booking_charges.stay_line_required"
    const val ERROR_BOOKING_CHARGES_STAY_LINE_REQUIRED = "Charges need exactly one line of type 'stay'"
    const val CODE_BOOKING_CHARGES_DUPLICATE_LINE_TYPE = "booking_charges.duplicate_line_type"
    const val ERROR_BOOKING_CHARGES_DUPLICATE_LINE_TYPE = "Charges can have at most one line of type 'tourist_tax'"
    const val CODE_BOOKING_CHARGES_DESCRIPTION_REQUIRED = "booking_charges.description_required"
    const val ERROR_BOOKING_CHARGES_DESCRIPTION_REQUIRED = "Lines of type 'extra' need a description"
    const val CODE_BOOKING_CHARGES_EXEMPTION_REASON_REQUIRED = "booking_charges.exemption_reason_required"
    const val ERROR_BOOKING_CHARGES_EXEMPTION_REASON_REQUIRED =
        "An exempt line needs an exemption_reason, and a taxable line can't have one"
    const val CODE_BOOKING_CHARGES_CATEGORY_FIXED_FOR_TYPE = "booking_charges.category_fixed_for_type"
    const val ERROR_BOOKING_CHARGES_CATEGORY_FIXED_FOR_TYPE =
        "Lines of type 'stay' and 'tourist_tax' always use the category 'accommodation_and_services'"
    const val CODE_BOOKING_CHARGES_UNSUPPORTED_CURRENCY = "booking_charges.unsupported_currency"
    const val ERROR_BOOKING_CHARGES_UNSUPPORTED_CURRENCY = "Only EUR is supported as currency"
    const val CODE_BOOKING_CHARGES_INVALID = "booking_charges.invalid"
    const val CODE_BOOKING_CHARGES_NOT_FOUND = "booking_charges.not_found"
    const val ERROR_BOOKING_CHARGES_NOT_FOUND = "This booking has no charges"
    const val CODE_BOOKING_CHARGES_OWNER_STAY = "booking_charges.owner_stay"
    const val ERROR_BOOKING_CHARGES_OWNER_STAY = "An owner stay has no cost, so it has no charges"
    const val CODE_BOOKING_CHARGES_NO_TAX_RATE = "booking_charges.no_tax_rate"
    const val ERROR_BOOKING_CHARGES_NO_TAX_RATE =
        "No tax rate is configured for this category in the property's country or region"
    const val ERROR_BOOKING_CHARGES_NO_TAX_RATE_SPECIAL_REGION =
        "The Canary Islands, Ceuta and Melilla are not supported yet"
    const val CODE_BOOKING_CHARGES_NOT_TAXED_ON_DATE = "booking_charges.not_taxed_on_date"
    const val ERROR_BOOKING_CHARGES_NOT_TAXED_ON_DATE =
        "A line is set to taxable, but its category isn't taxed yet on the tax point date"
    const val CODE_BOOKING_CHARGES_LOCKED = "booking_charges.locked"
    const val ERROR_BOOKING_CHARGES_LOCKED = "These charges are already invoiced and can't be changed"

    // Reports
    const val CODE_REPORTS_INVALID_RANGE = "reports.invalid_range"
    const val ERROR_REPORTS_INVALID_RANGE = "'from' and 'to' are required ISO dates, 'from' not after 'to' and the range at most one year long"

    // Issuers and invoices (INV-*). Returned to the frontend for translated error display.
    const val CODE_ISSUERS_NOT_FOUND = "issuers.not_found"
    const val ERROR_ISSUERS_NOT_FOUND = "Issuer not found"
    const val CODE_ISSUERS_INVALID = "issuers.invalid"
    const val CODE_ISSUERS_UNKNOWN_COUNTRY = "issuers.unknown_country"
    const val ERROR_ISSUERS_UNKNOWN_COUNTRY = "Unknown country: use an ISO 3166-1 alpha-2 code"
    const val CODE_ISSUERS_CITY_REQUIRED = "issuers.city_required"
    const val ERROR_ISSUERS_CITY_REQUIRED = "A Spanish address needs province_id and city_id"
    const val CODE_ISSUERS_UNKNOWN_CITY = "issuers.unknown_city"
    const val ERROR_ISSUERS_UNKNOWN_CITY = "Unknown city_id, or it doesn't belong to province_id"
    const val CODE_ISSUERS_TAX_ID_LOCKED = "issuers.tax_id_locked"
    const val ERROR_ISSUERS_TAX_ID_LOCKED =
        "This issuer has invoices, so its tax ID can't change: create a new issuer for the new holder"
    const val CODE_ISSUERS_HAS_INVOICES = "issuers.has_invoices"
    const val ERROR_ISSUERS_HAS_INVOICES = "This issuer has invoices and can't be deleted: archive it instead"
    const val CODE_ISSUERS_DEFAULT_REQUIRED = "issuers.default_required"
    const val ERROR_ISSUERS_DEFAULT_REQUIRED = "Make another issuer the default before archiving or deleting this one"
    const val CODE_ISSUERS_ARCHIVED = "issuers.archived"
    const val ERROR_ISSUERS_ARCHIVED = "This issuer is archived"
    const val CODE_PROPERTIES_INVALID_ISSUER = "properties.invalid_issuer"
    const val ERROR_PROPERTIES_INVALID_ISSUER = "issuer_id must be an active issuer of the property's account"

    const val CODE_INVOICES_NOT_FOUND = "invoices.not_found"
    const val ERROR_INVOICES_NOT_FOUND = "Invoice not found"
    const val CODE_INVOICES_INVALID = "invoices.invalid"
    const val CODE_INVOICES_NO_ISSUER = "invoices.no_issuer"
    const val ERROR_INVOICES_NO_ISSUER = "There is no issuer for this property: create one first"
    const val CODE_INVOICES_NO_CHARGES = "invoices.no_charges"
    const val ERROR_INVOICES_NO_CHARGES = "This booking has no charges to invoice"
    const val CODE_INVOICES_OWNER_STAY = "invoices.owner_stay"
    const val ERROR_INVOICES_OWNER_STAY = "Owner stays aren't invoiced"
    const val CODE_INVOICES_ALREADY_ISSUED = "invoices.already_issued"
    const val ERROR_INVOICES_ALREADY_ISSUED = "This booking already has an invoice: issue a rectifying invoice to change it"
    const val CODE_INVOICES_ALREADY_CANCELLED = "invoices.already_cancelled"
    const val ERROR_INVOICES_ALREADY_CANCELLED = "This invoice was already cancelled by a rectifying invoice"
    const val CODE_INVOICES_NOT_ORIGINAL = "invoices.not_original"
    const val ERROR_INVOICES_NOT_ORIGINAL = "Rectify the original invoice, not a rectifying one"
    const val CODE_INVOICES_ZERO_TOTAL = "invoices.zero_total"
    const val ERROR_INVOICES_ZERO_TOTAL = "An invoice can't have a total of 0"
    const val CODE_INVOICES_SIMPLIFIED_OVER_LIMIT = "invoices.simplified_over_limit"
    const val ERROR_INVOICES_SIMPLIFIED_OVER_LIMIT = "A simplified invoice can't exceed 400 €: issue a complete invoice"
    const val CODE_INVOICES_RECIPIENT_REQUIRED = "invoices.recipient_required"
    const val ERROR_INVOICES_RECIPIENT_REQUIRED =
        "A complete invoice needs the recipient's name and address (street, postal code, city, country)"
    const val CODE_INVOICES_COMPANY_TAX_ID_REQUIRED = "invoices.company_tax_id_required"
    const val ERROR_INVOICES_COMPANY_TAX_ID_REQUIRED = "An invoice to a company needs its tax ID"
    const val CODE_INVOICES_EXEMPTION_NOTE_REQUIRED = "invoices.exemption_note_required"
    const val ERROR_INVOICES_EXEMPTION_NOTE_REQUIRED =
        "A line is exempt for another reason: give the legal reference in exemption_note"
    const val CODE_INVOICES_NOTHING_TO_RECTIFY = "invoices.nothing_to_rectify"
    const val ERROR_INVOICES_NOTHING_TO_RECTIFY = "The rectifying invoice would change nothing"
    const val CODE_INVOICES_DOCUMENT_UNAVAILABLE = "invoices.document_unavailable"
    const val ERROR_INVOICES_DOCUMENT_UNAVAILABLE = "The invoice PDF can't be read right now"
    const val CODE_INVOICES_INVALID_EMAIL = "invoices.invalid_email"
    const val ERROR_INVOICES_INVALID_EMAIL = "email must be a valid email address"
    const val CODE_INVOICES_CHANGED = "invoices.changed"
    const val ERROR_INVOICES_CHANGED = "The booking's invoices changed meanwhile: review the rectifying invoice and try again"
    const val ERROR_INVOICES_CHARGES_REQUIRED = "amounts_changed needs the corrected charges"
    const val ERROR_INVOICES_RECIPIENT_MISSING = "recipient_changed needs the corrected recipient"
    const val ERROR_INVOICES_NOTE_REQUIRED = "other needs a note"
    const val ERROR_INVOICES_CANCEL_TAKES_NOTHING = "booking_cancelled takes neither charges nor recipient"
    const val ERROR_INVOICES_RECIPIENT_TAKES_NO_CHARGES = "recipient_changed takes no charges"
    const val ERROR_INVOICES_INVALID_KIND = "kind must be invoice or rectifying"
    const val CODE_INVOICES_BOOK_INVALID_PERIOD = "invoices.book_invalid_period"
    const val ERROR_INVOICES_BOOK_INVALID_PERIOD = "The period must have from on or before to, and last a year at most"
    const val ERROR_INVOICES_BOOK_PARAMS = "issuer_id, from and to are required"

    // Shared by the invoicing inputs; format with the field name (and the limit).
    const val ERROR_FIELD_TOO_LONG = "%s must not exceed %d characters"
    const val ERROR_FIELD_INCORRECT_FORMAT = "%s has an incorrect format"
    const val ERROR_BOOKING_CHARGES_TOTAL_TOO_HIGH = "The total, VAT included, must not exceed %d cents"
}
