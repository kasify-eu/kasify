import { ApiClient, createApiConfig, handleApiError } from "~/lib/api-client";
import dayjs from "dayjs";
import "dayjs/locale/es";
import { useState } from "react";
import { useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Container, Pagination } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import {
  IconBucketDroplet,
  IconCalendarEvent,
  IconCategory,
  IconChecklist,
  IconChevronRight,
  IconClock,
  IconPlant,
  IconSparkles,
  IconTool,
  IconUser,
} from "@tabler/icons-react";
import type { Dayjs } from "dayjs";
import type { Route } from "./+types/index";
import { EmptyState } from "~/components/empty-state/empty-state";
import { LoaderError } from "~/components/loader-error";
import { TaskDetailsPanel } from "~/components/task-details-panel";
import {
  DateTile,
  ListEmpty,
  ListGroup,
  ListHeader,
  ListPage,
  ListRow,
  PillMenu,
  PropertyTag,
  RowAction,
  ViewToggle,
  listClasses as classes,
  type ListView,
} from "~/components/list-kit";
import { propertyColor } from "~/lib/agenda";
import { usePreferences, usePropertyMemory } from "~/lib/preferences";
import {
  formatRange,
  groupByMonth,
  groupTitle,
  DEFAULT_PERIOD,
  isPeriodKey,
  ISO,
  parsePeriod,
  periodOptions as listPeriodOptions,
  periodRange,
  weekStart,
  type TimeGroup,
} from "~/lib/list-periods";
import type { Task, TaskType } from "~/types/tasks";

const PAGE_SIZE = 30;

const TASK_TYPES: TaskType[] = ["cleaning", "maintenance", "pool", "gardening"];

function isTaskType(value: string | null): value is TaskType {
  return (TASK_TYPES as string[]).includes(value ?? "");
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const today = dayjs().format(ISO);
  const period = parsePeriod(url.searchParams.get("period"));
  const page = Math.max(0, parseInt(url.searchParams.get("page") || "0", 10) || 0);
  const typeParam = url.searchParams.get("task_type");
  const [scheduled_from, scheduled_to] = periodRange(today, period);

  // Every task of the period, whatever its status (the API leaves cancelled tasks out by default).
  const query = {
    property_id: url.searchParams.get("property_id") || undefined,
    task_type: isTaskType(typeParam) ? typeParam : undefined,
    scheduled_from,
    scheduled_to,
  };

  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const [propertiesResponse, tasksResponse] = await Promise.all([
      apiClient.getProperties(),
      apiClient.getTasks({ ...query, page, size: PAGE_SIZE }),
    ]);

    const properties = propertiesResponse.data.properties;
    return {
      tasks: tasksResponse.data.tasks,
      total: tasksResponse.data.total ?? 0,
      period,
      today,
      page,
      hasProperties: properties.length > 0,
      properties: properties.map((p) => ({ id: p.id, name: p.name })),
      error: null,
    };
  } catch (error) {
    const apiError = handleApiError(error);
    return {
      tasks: [] as Task[],
      total: 0,
      period,
      today,
      page: 0,
      hasProperties: true,
      properties: [] as { id: string; name: string }[],
      error: apiError.message,
    };
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Kasify | Tasks" }];
}

type TFn = ReturnType<typeof useTranslation>["t"];

/*
 * Task datetimes are property-local wall-clock times labelled with a `Z`.
 * Read the date and time straight from the string so no timezone shifts them.
 */
const dateOf = (task: Task) => task.from.slice(0, 10);
const timeOf = (iso: string) => iso.slice(11, 16);

function durationLabel(task: Task, t: TFn): string | null {
  const minutes = dayjs(task.to.slice(0, 16)).diff(dayjs(task.from.slice(0, 16)), "minute");
  if (!(minutes > 0)) return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours && rest) return t("tasksList.duration.hoursMinutes", { hours, minutes: rest });
  if (hours) return t("tasksList.duration.hours", { count: hours });
  return t("tasksList.duration.minutes", { count: rest });
}

const TYPE_STYLE: Record<TaskType, { bg: string; fg: string; Icon: typeof IconSparkles }> = {
  cleaning: { bg: "#FEF3C7", fg: "#B45309", Icon: IconSparkles },
  maintenance: { bg: "#E0F2FE", fg: "#0369A1", Icon: IconTool },
  pool: { bg: "#CFFAFE", fg: "#0E7490", Icon: IconBucketDroplet },
  gardening: { bg: "#DCFCE7", fg: "#15803D", Icon: IconPlant },
};

function TypeIcon({ type }: { type?: TaskType }) {
  const style = type ? TYPE_STYLE[type] : null;
  const Icon = style?.Icon ?? IconChecklist;
  return (
    <span className={classes.typeIcon} style={{ background: style?.bg ?? "#F1F5F9", color: style?.fg ?? "#475569" }} aria-hidden="true">
      <Icon size={16} stroke={2} />
    </span>
  );
}

function typeLabel(task: Task, t: TFn): string {
  // Crew members viewing someone else's task get a redacted task without a type.
  return task.task_type ? t(`tasks.type.${task.task_type}`) : t("tasksList.untitled");
}

/** Upcoming groups: Hoy, Mañana, Resto de la semana, Más adelante. */
function groupTasks(tasks: Task[], today: string): TimeGroup<Task>[] {
  const todayD = dayjs(today);
  const tomorrow = todayD.add(1, "day").format(ISO);
  const sunday = weekStart(today).add(6, "day");
  const groups: Record<string, TimeGroup<Task>> = {};
  const make = (key: string, titleKey: string, extra: Partial<TimeGroup<Task>> = {}) =>
    (groups[key] ??= { key, titleKey, items: [], ...extra });

  for (const task of tasks) {
    const date = dateOf(task);
    let group: TimeGroup<Task>;
    if (date === today) group = make("today", "tasksList.group.today", { tone: "accent" });
    else if (date === tomorrow) group = make("tomorrow", "tasksList.group.tomorrow");
    else if (!dayjs(date).isAfter(sunday, "day"))
      group = make("restOfWeek", "tasksList.group.restOfWeek", { range: [todayD.add(2, "day"), sunday] as [Dayjs, Dayjs] });
    else group = make("later", "tasksList.group.later");
    group.items.push(task);
  }
  return ["today", "tomorrow", "restOfWeek", "later"].flatMap((key) => (groups[key] ? [groups[key]] : []));
}

function TaskRow({
  task,
  today,
  color,
  onOpen,
}: {
  task: Task;
  today: string;
  color: string;
  onOpen: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const date = dateOf(task);
  const duration = durationLabel(task, t);

  return (
    <ListRow onOpen={onOpen} label={`${typeLabel(task, t)} · ${task.property?.name ?? ""}`}>
      <DateTile date={dayjs(date)} tone={date === today ? "accent" : undefined} lang={lang} />
      <div className={classes.main}>
        <div className={classes.titleLine}>
          <TypeIcon type={task.task_type} />
          <span className={classes.rowTitle}>{typeLabel(task, t)}</span>
        </div>
        <div className={classes.meta}>
          <PropertyTag name={task.property?.name ?? t("tasks.unknownProperty")} color={color} />
          <span className={classes.metaItem}>
            <IconUser size={14} stroke={1.75} />
            {task.assigned_to_name || <span className={classes.muted}>{t("timeline.unassigned")}</span>}
          </span>
        </div>
      </div>
      <div className={classes.side}>
        <span className={classes.sideMain}>
          {timeOf(task.from)} – {timeOf(task.to)}
        </span>
        {duration && (
          <span className={classes.sideSub}>
            <IconClock size={13} stroke={2} />
            {duration}
          </span>
        )}
      </div>
      <div className={classes.actions}>
        {/* Reassignment lives in the task details panel (crew assignment section), as in the Agenda. */}
        <RowAction onClick={onOpen}>{t("timeline.actions.reassign")}</RowAction>
        <RowAction onClick={onOpen}>
          {t("timeline.actions.viewTask")}
          <IconChevronRight size={14} stroke={2} />
        </RowAction>
      </div>
    </ListRow>
  );
}

function TasksTableView({
  tasks,
  today,
  colorOf,
  onOpen,
}: {
  tasks: Task[];
  today: string;
  colorOf: (propertyId: string) => string;
  onOpen: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const longDate = (d: string) => dayjs(d).locale(lang).format(dayjs(d).isSame(dayjs(today), "year") ? "ddd D MMM" : "ddd D MMM YYYY").replace(/\./g, "");
  return (
    <div className={classes.card}>
      <div className={classes.tableWrap}>
        <table className={classes.table}>
          <thead>
            <tr>
              <th>{t("tasksList.col.date")}</th>
              <th>{t("tasksList.col.type")}</th>
              <th>{t("tasksList.col.property")}</th>
              <th>{t("tasksList.col.assignedTo")}</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
                <tr
                  key={task.id}
                  tabIndex={0}
                  onClick={() => onOpen(task.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpen(task.id);
                    }
                  }}
                >
                  <td>
                    {/* Date and time in one column to save width. */}
                    <span className={`${classes.cellStrong} ${classes.stayDates}`}>{longDate(dateOf(task))}</span>
                    <span className={classes.cellSub}>
                      {timeOf(task.from)} – {timeOf(task.to)}
                    </span>
                  </td>
                  <td>
                    <span className={classes.metaItem}>
                      <TypeIcon type={task.task_type} />
                      {typeLabel(task, t)}
                    </span>
                  </td>
                  <td>
                    <span className={classes.metaItem}>
                      <span className={classes.dot} style={{ background: colorOf(task.property?.id ?? "") }} />
                      {task.property?.name ?? t("tasks.unknownProperty")}
                    </span>
                  </td>
                  <td>{task.assigned_to_name || <span className={classes.muted}>{t("timeline.unassigned")}</span>}</td>
                </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GroupedRows({
  groups,
  today,
  lang,
  colorOf,
  onOpen,
}: {
  groups: TimeGroup<Task>[];
  today: string;
  lang: string;
  colorOf: (propertyId: string) => string;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={classes.groups}>
      {groups.map((group) => (
        <ListGroup
          key={group.key}
          title={groupTitle(group, today, lang, t)}
          range={group.range && group.titleKey !== "lists.group.month" ? formatRange(group.range, lang) : undefined}
          count={t("tasksList.count", { count: group.items.length })}
          tone={group.tone}
        >
          {group.items.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={today}
              color={colorOf(task.property?.id ?? "")}
              onOpen={() => onOpen(task.id)}
            />
          ))}
        </ListGroup>
      ))}
    </div>
  );
}

export default function TasksList() {
  const { tasks, total, period, today, page, hasProperties, properties, error } =
    useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [panelOpened, setPanelOpened] = useState(false);
  const [view, setView] = useLocalStorage<ListView>({ key: "kasify-tasks-view", defaultValue: "rows" });
  const [, updatePrefs] = usePreferences();
  const rememberProperty = usePropertyMemory("property_id", error ? null : properties.map((p) => p.id));

  if (error) {
    return <LoaderError title={t("tasks.title")} />;
  }

  /** The current URL with some params changed; filters always go back to page 1. */
  const hrefWith = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    params.delete("page");
    const qs = params.toString();
    return `/tasks${qs ? `?${qs}` : ""}`;
  };
  const go = (changes: Record<string, string | null>) => navigate(hrefWith(changes), { preventScrollReset: true });

  const propertyIds = properties.map((p) => p.id);
  const colorOf = (id: string) => propertyColor(id, propertyIds);

  const openTask = (id: string) => {
    setSelectedTaskId(id);
    setPanelOpened(true);
  };

  const propertyOptions = [
    { value: "", label: t("bookingsList.allProperties") },
    ...properties.map((p) => ({ value: p.id, label: p.name, color: colorOf(p.id) })),
  ];

  const periodOptions = listPeriodOptions(t);

  const taskType = searchParams.get("task_type") ?? "";
  const typeOptions = [
    { value: "", label: t("tasksList.allTypes") },
    ...TASK_TYPES.map((type) => ({ value: type, label: t(`tasks.type.${type}`) })),
  ];
  const selectedProperty = searchParams.get("property_id");

  const groups = [
    // Chronological, as the API pages them: earlier days by month, then Hoy, Mañana…
    ...groupByMonth(tasks.filter((task) => dateOf(task) < today), dateOf, "asc", "earlier-"),
    ...groupTasks(tasks.filter((task) => dateOf(task) >= today), today),
  ];

  const hasFilters = ["property_id", "task_type"].some((k) => searchParams.has(k));
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <Container fluid={true}>
      <ListPage actionsWidth={220}>
        <ListHeader
          title={t("tasks.title")}
          summary={hasProperties ? t("tasksList.count", { count: total }) : undefined}
          action={hasProperties ? { label: t("tasks.create"), to: "/tasks/new" } : undefined}
        />

        {!hasProperties ? (
          <EmptyState
            title={t("tasks.emptyNoPropertiesTitle")}
            subtitle={t("tasks.emptyNoPropertiesSubtitle")}
            image="/icons/clipboard.svg"
            button={{ name: t("common.addFirstProperty"), url: "/properties/new" }}
          />
        ) : (
          <>
            <div className={classes.filters}>
              <div className={classes.filterRow}>
                <PillMenu
                    label={t("bookingsList.period.label")}
                    value={period}
                    options={periodOptions}
                    onChange={(value) => {
                      if (isPeriodKey(value)) updatePrefs({ listPeriod: value });
                      go({ period: value === DEFAULT_PERIOD ? null : value });
                    }}
                    icon={<IconCalendarEvent size={15} stroke={2} />}
                    active={period !== DEFAULT_PERIOD}
                  />
                {properties.length > 1 && (
                  <PillMenu
                    label={t("bookingsList.propertiesLabel")}
                    value={selectedProperty ?? ""}
                    options={propertyOptions}
                    onChange={(value) => {
                      rememberProperty(value || null);
                      go({ property_id: value || null });
                    }}
                    active={!!selectedProperty}
                  />
                )}
                <PillMenu
                  label={t("tasksList.type")}
                  value={taskType}
                  options={typeOptions}
                  onChange={(value) => go({ task_type: value || null })}
                  icon={<IconCategory size={15} stroke={2} />}
                  active={!!taskType}
                />
                <span className={classes.spacer} />
                <ViewToggle
                  value={view}
                  onChange={setView}
                  rowsLabel={t("lists.view.rows")}
                  tableLabel={t("lists.view.table")}
                  label={t("lists.view.label")}
                />
              </div>
            </div>

            {tasks.length === 0 ? (
              <ListEmpty
                icon={<IconChecklist size={26} stroke={1.75} />}
                title={t("tasksList.empty.title")}
                text={hasFilters ? t("tasksList.empty.filtered") : t("tasksList.empty.text")}
                action={{ label: t("tasks.create"), to: "/tasks/new" }}
              />
            ) : view === "table" ? (
              <>
                <div className={classes.hideOnPhone}>
                  <TasksTableView tasks={tasks} today={today} colorOf={colorOf} onOpen={openTask} />
                </div>
                <div className={classes.phoneOnly}>
                  <GroupedRows groups={groups} today={today} lang={lang} colorOf={colorOf} onOpen={openTask} />
                </div>
              </>
            ) : (
              <GroupedRows groups={groups} today={today} lang={lang} colorOf={colorOf} onOpen={openTask} />
            )}

            {totalPages > 1 && (
              <div className={classes.pagination}>
                <Pagination
                  total={totalPages}
                  value={page + 1}
                  radius="xl"
                  onChange={(p) => {
                    const params = new URLSearchParams(searchParams);
                    params.set("page", String(p - 1));
                    navigate(`/tasks?${params}`);
                  }}
                />
              </div>
            )}
          </>
        )}
      </ListPage>

      <TaskDetailsPanel
        taskId={selectedTaskId}
        opened={panelOpened}
        onClose={() => {
          setPanelOpened(false);
          setSelectedTaskId(null);
          revalidate();
        }}
      />
    </Container>
  );
}
