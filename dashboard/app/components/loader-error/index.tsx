import { Container } from "@mantine/core";
import { useRevalidator } from "react-router";
import { useTranslation } from "react-i18next";
import { PageError } from "~/components/error-message";
import { ListHeader, ListPage } from "~/components/list-kit";

type LoaderErrorProps = {
  /** The page title, kept so the page still says where you are. Omit when the page has no header. */
  title?: string;
  /** Overrides the generic message (the error boundary shows the error itself in development). */
  message?: string;
};

/** Shown by a page whose loader failed: the page header, then an error state with a retry button. */
export function LoaderError({ title, message }: LoaderErrorProps) {
  const { t } = useTranslation();
  const revalidator = useRevalidator();
  const retrying = revalidator.state === "loading";

  return (
    <Container fluid={true}>
      <ListPage>
        {title && <ListHeader title={title} />}
        <PageError
          title={t("common.loaderErrorTitle")}
          message={message ?? t("common.loaderErrorMessage")}
          action={{ label: t("common.retry"), onClick: () => revalidator.revalidate(), busy: retrying }}
        />
      </ListPage>
    </Container>
  );
}
