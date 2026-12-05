import { useEffect, useState } from "react";
import { Button, Container } from "@mantine/core";
import { isRouteErrorResponse, useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { ErrorMessage } from "~/components/error-message";
import { RATE_LIMIT_CODE, type RateLimitErrorData } from "~/lib/api-client";

/** The 429 route error thrown by `throwIfRateLimited`, or null for any other error. */
export function getRateLimitError(error: unknown): RateLimitErrorData | null {
  if (!isRouteErrorResponse(error) || error.status !== 429) return null;
  const body = error.data as Partial<RateLimitErrorData> | undefined;
  return {
    code: RATE_LIMIT_CODE,
    retryAfter: typeof body?.retryAfter === "number" ? body.retryAfter : 30,
  };
}

/**
 * Shown by the error boundaries when the API rate limit is hit. Counts down
 * the API's `Retry-After` delay, then reloads the page data by itself.
 */
export function RateLimitNotice({ retryAfter }: { retryAfter: number }) {
  const { t } = useTranslation();
  const revalidator = useRevalidator();
  const [secondsLeft, setSecondsLeft] = useState(retryAfter);
  const retrying = revalidator.state === "loading";

  // Still mounted once a retry has finished: it hit the limit again, so
  // count down the (new) delay once more.
  useEffect(() => {
    if (revalidator.state === "idle") setSecondsLeft(retryAfter);
  }, [retryAfter, revalidator.state]);

  useEffect(() => {
    if (secondsLeft <= 0) {
      revalidator.revalidate();
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revalidator changes identity on every state change
  }, [secondsLeft]);

  return (
    <Container fluid={true}>
      <ErrorMessage
        title={t("common.rateLimitedTitle")}
        message={
          retrying || secondsLeft <= 0
            ? t("common.rateLimitedRetrying")
            : t("common.rateLimitedMessage", { count: secondsLeft })
        }
      >
        <Button
          variant="light"
          color="dark"
          size="xs"
          loading={retrying}
          onClick={() => revalidator.revalidate()}
        >
          {t("common.retryNow")}
        </Button>
      </ErrorMessage>
    </Container>
  );
}
