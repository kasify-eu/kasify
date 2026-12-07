import { useState, type FormEvent } from "react";
import { Box, Group, Stack, Text, Container } from "@mantine/core";
import { Link, redirect, useLoaderData, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import {
  IconAlertCircle,
  IconArrowRight,
  IconId,
  IconKey,
  IconLogin,
  IconLogout,
  IconPlus,
  IconSparkles,
  IconUser,
  IconUserPlus,
  IconUsers,
  IconUsersGroup,
} from "@tabler/icons-react";
import tl from "~/components/activity-timeline/index.module.css";
import {
  ApiClient,
  ApiClientError,
  createApiConfig,
  handleApiError,
} from "~/lib/api-client";
import { userContext } from "~/context";
import { LoaderError } from "~/components/loader-error";
import { ListPage } from "~/components/list-kit";
import { showSuccessToast } from "~/lib/toast";
import classes from "./welcome.module.css";
import type { Route } from "./+types/welcome";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Welcome" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = context.get(userContext);
  try {
    const apiClient = await ApiClient.createAuthenticated(
      request,
      createApiConfig(),
    );

    const properties = await apiClient.getProperties();

    // Established users never see the welcome screen.
    if (properties.data.properties.length > 0) {
      return redirect("/timeline");
    }

    return { givenName: user?.given_name ?? null, error: null };
  } catch (error) {
    const apiError = handleApiError(error);
    return { givenName: user?.given_name ?? null, error: apiError.message };
  }
}

function translateErrorCode(
  t: ReturnType<typeof useTranslation>["t"],
  code: string | null | undefined,
  fallback: string,
): string {
  if (code) {
    const key = `welcome.error.${code}`;
    const translated = t(key);
    if (translated !== key) return translated;
  }
  return fallback || t("welcome.joinError");
}

// Static, non-interactive replica of a real ActivityTimeline row — reuses the
// timeline's own CSS module so the preview matches the live screen exactly.
function PreviewRow({
  kind,
  time,
  sub,
  icon,
  title,
  meta,
}: {
  kind: "check_in" | "check_out" | "cleaning";
  time: string;
  sub: string;
  icon: React.ReactNode;
  title: string;
  meta: React.ReactNode;
}) {
  return (
    <Box className={tl.row} data-kind={kind} style={{ cursor: "default" }}>
      <Box className={tl.time}>
        <span className={tl.timeMain}>{time}</span>
        <span className={tl.timeSub}>{sub}</span>
      </Box>
      <Box className={tl.disc} data-kind={kind}>
        {icon}
      </Box>
      <Box className={tl.body}>
        <span className={tl.title}>{title}</span>
        <Box className={tl.meta}>{meta}</Box>
      </Box>
    </Box>
  );
}

function PreviewPropertyBlock({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  return (
    <Box className={tl.pblock}>
      <Box className={tl.pblockHead}>
        <Text component="span" className={tl.pblockHeadName}>
          {name}
        </Text>
      </Box>
      <Box className={tl.pblockBody}>{children}</Box>
    </Box>
  );
}

type NextStep = {
  key: "ses" | "locks" | "team";
  icon: React.ReactNode;
  /** Missing: the step needs a property first. */
  to?: string;
};

const NEXT_STEPS: NextStep[] = [
  { key: "ses", icon: <IconId size={20} stroke={1.75} />, to: "/integrations/ses-hospedajes" },
  { key: "locks", icon: <IconKey size={20} stroke={1.75} />, to: "/integrations" },
  { key: "team", icon: <IconUsersGroup size={20} stroke={1.75} /> },
];

export default function Welcome() {
  const { givenName, error } = useLoaderData<typeof loader>();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const title = givenName ? t("welcome.titleNamed", { name: givenName }) : t("welcome.title");

  if (error) {
    return <LoaderError title={title} />;
  }

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setJoinError(t("welcome.codeError"));
      return;
    }
    setLoading(true);
    setJoinError(null);
    try {
      const apiClient = ApiClient.createFromBrowser(createApiConfig());
      const response = await apiClient.acceptInvitation(code.trim());
      showSuccessToast(
        t("propertyJoinModal.successSubtitlePlain", {
          propertyName: response.data.propertyName,
        }),
      );
      navigate("/timeline");
    } catch (err) {
      const errorCode = err instanceof ApiClientError ? err.code : null;
      setJoinError(translateErrorCode(t, errorCode, ""));
      setLoading(false);
    }
  };

  return (
    <Container fluid={true}>
    <ListPage>
      <header className={classes.header}>
        <p className={classes.eyebrow}>{t("welcome.eyebrow")}</p>
        <h1 className={classes.title}>{title}</h1>
        <p className={classes.summary}>{t("welcome.summary")}</p>
      </header>

      <section className={classes.hero}>
        <div className={classes.heroText}>
          <span className={classes.stepChip}>{t("welcome.hero.chip")}</span>
          <h2 className={classes.heroTitle}>{t("welcome.hero.title")}</h2>
          <p className={classes.heroLead}>{t("welcome.hero.lead")}</p>
          <ul className={classes.heroList}>
            {(["channels", "times", "later"] as const).map((k) => (
              <li key={k}>
                <span className={classes.tick} aria-hidden="true" />
                {t(`welcome.hero.point.${k}`)}
              </li>
            ))}
          </ul>
          <div className={classes.heroActions}>
            <Link to="/properties/new" className={classes.primary}>
              <IconPlus size={18} stroke={2.25} />
              {t("welcome.hero.cta")}
            </Link>
            <span className={classes.heroMeta}>{t("welcome.hero.time")}</span>
          </div>
        </div>

        {/* Decorative preview mirroring the real Agenda (reuses its CSS). */}
        <div className={classes.preview} aria-hidden="true">
          <p className={classes.previewLabel}>{t("welcome.preview.label")}</p>
          <Box className={tl.root} style={{ paddingBottom: 0 }}>
            <Group className={tl.day} gap="md" wrap="nowrap" align="baseline" style={{ position: "static" }}>
              <Group gap={6} align="baseline" wrap="nowrap">
                <Text component="span" className={tl.dayRel}>
                  {t("welcome.preview.day")}
                </Text>
              </Group>
              <Box className={tl.daySpacer} />
            </Group>
            <Stack gap={10} className={tl.sectionBody}>
              <PreviewPropertyBlock name={t("welcome.preview.property")}>
                <PreviewRow
                  kind="check_out"
                  time="11:00"
                  sub={t("timeline.checkOut")}
                  icon={<IconLogout size={18} stroke={2.25} />}
                  title="Tom Becker"
                  meta={
                    <span className={tl.channel}>
                      <span className={tl.channelDot} data-brand="booking" />
                      Booking.com
                    </span>
                  }
                />
                <PreviewRow
                  kind="cleaning"
                  time="12:30"
                  sub="– 14:00"
                  icon={<IconSparkles size={18} stroke={2.25} />}
                  title={t("timeline.cleaning")}
                  meta={
                    <span className={tl.mk}>
                      <IconUser size={12} />
                      <span className={tl.mkVal}>Lucía</span>
                    </span>
                  }
                />
                <PreviewRow
                  kind="check_in"
                  time="16:00"
                  sub={t("timeline.checkIn")}
                  icon={<IconLogin size={18} stroke={2.25} />}
                  title="María García"
                  meta={
                    <>
                      <span className={tl.mk}>
                        <IconUsers size={12} />
                        <span className={tl.mkVal}>{t("timeline.adults", { count: 2 })}</span>
                      </span>
                      <span className={tl.mkSep} />
                      <span className={tl.channel}>
                        <span className={tl.channelDot} data-brand="airbnb" />
                        {t("timeline.channelAirbnb")}
                      </span>
                      <span className={tl.mkSep} />
                      <span className={tl.mk}>
                        <span className={tl.statusDot} data-state="completed" />
                        <span className={tl.mkVal}>{t("welcome.preview.checkinDone")}</span>
                      </span>
                    </>
                  }
                />
              </PreviewPropertyBlock>
            </Stack>
          </Box>
        </div>
      </section>

      <section aria-labelledby="welcome-next">
        <h2 id="welcome-next" className={classes.sectionTitle}>
          {t("welcome.next.title")}
        </h2>
        <ol className={classes.nextGrid}>
          {NEXT_STEPS.map((step, i) => (
            <li key={step.key} className={classes.nextCard}>
              <div className={classes.nextHead}>
                <span className={classes.nextIcon} aria-hidden="true">
                  {step.icon}
                </span>
                <span className={classes.nextNumber}>{t("welcome.next.step", { n: i + 2 })}</span>
              </div>
              <h3 className={classes.nextTitle}>{t(`welcome.next.${step.key}.title`)}</h3>
              <p className={classes.nextText}>{t(`welcome.next.${step.key}.text`)}</p>
              {step.to ? (
                <Link to={step.to} className={classes.nextLink}>
                  {t(`welcome.next.${step.key}.cta`)}
                  <IconArrowRight size={14} stroke={2} />
                </Link>
              ) : (
                <span className={classes.nextLater}>{t(`welcome.next.${step.key}.cta`)}</span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <form className={classes.invite} onSubmit={handleJoin} noValidate>
        <span className={classes.inviteIcon} aria-hidden="true">
          <IconUserPlus size={20} stroke={1.75} />
        </span>
        <div className={classes.inviteText}>
          <h2 className={classes.inviteTitle}>{t("welcome.invite.title")}</h2>
          <p className={classes.inviteSubtitle}>{t("welcome.invite.text")}</p>
          {joinError && (
            <p className={classes.inviteError} role="alert">
              <IconAlertCircle size={15} stroke={2} />
              {joinError}
            </p>
          )}
        </div>
        <div className={classes.inviteForm}>
          <input
            className={classes.inviteInput}
            value={code}
            onChange={(e) => {
              setCode(e.currentTarget.value.trim());
              if (joinError) setJoinError(null);
            }}
            placeholder={t("welcome.invitePlaceholder")}
            aria-label={t("welcome.invite.label")}
            disabled={loading}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className={classes.secondary} disabled={loading || !code.trim()}>
            {loading ? t("welcome.invite.joining") : t("welcome.inviteButton")}
          </button>
        </div>
      </form>
    </ListPage>
    </Container>
  );
}
