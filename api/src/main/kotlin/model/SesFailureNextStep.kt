package eu.kasify.model

/** What happens after a failed SES communication; picks the guidance text in the owner notification. */
enum class SesFailureNextStep {
    /** Kasify retries on the next job tick. */
    AutoRetry,

    /** Kasify files it once the owner completes the booking's data. */
    CompleteBooking,

    /** Kasify won't retry: the owner has to check the SES portal or contact support. */
    ManualReview,
}
