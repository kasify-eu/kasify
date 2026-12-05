import { ApiClient, createApiConfig, handleApiError } from "~/lib/api-client";
import dayjs from "dayjs";
import "dayjs/locale/es";
import { useState } from "react";
import { Link, useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Container, Pagination } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import {
  IconBucketDroplet,
  IconCalendarEvent,
  IconCategory,
  IconChecklist,
  IconAlertTriangle,
  IconChevronRight,
  IconClock,
  IconPlant,
  IconSparkles,
  IconTool,
  IconUser,
  IconX,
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
  StatusPill,
  ViewToggle,
  listClasses as classes,
  type ListView,
  type StatusTone,
} from "~/components/list-kit";
import { propertyColor } from "~/lib/agenda";
import { usePreferences, usePropertyMemory } from "~/lib/preferences";
import {
  formatRange,
  groupByMonth,
  groupByMonthDesc,
  groupTitle,
  DEFAULT_PERIOD,
  isPeriodKey,
  ISO,
  parsePeriod,
  periodOptions as listPeriodOptions,
  periodRange,
  weekStart,
  type PeriodKey,
  type TimeGroup,
} from "~/lib/list-periods";
import type { Task, TaskType } from "~/types/tasks";

const PAGE_SIZE = 30;
// Overdue pending tasks outside the period are flagged above the list when they are this recent.
const OVERDUE_DAYS = 7;

const TABS = ["all", "pending", "today", "done"] as const;
type Tab = (typeof TABS)[number];

const TASK_TYPES: TaskType[] = ["cleaning", "maintenance", "pool", "gardening"];

function parseTab(value: string | null): Tab {
  return (TABS as readonly string[]).includes(value ?? "") ? (value as Tab) : "pending";
}

function isTaskType(value: string | null): value is TaskType {
  return (TASK_TYPES as string[]).includes(value ?? "");
}

/** API filters per tab: status and the scheduled date window (the period, except "today"). */
function queryFor(tab: Tab, today: string, period: PeriodKey) {
  const [scheduled_from, scheduled_to] = periodRange(today, period);
  switch (tab) {
    case "all":
      // Every state (the API leaves cancelled tasks out by default).
      return { scheduled_from, scheduled_to };
    case "pending":
      return { status: "pending" as const, scheduled_from, scheduled_to };
    case "today":
      return { scheduled_from: today, scheduled_to: today };
    case "done":
      return { status: "completed" as const, scheduled_from, scheduled_to };
  }
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const today = dayjs().format(ISO);
  const tab = parseTab(url.searchParams.get("tab"));
  const period = parsePeriod(url.searchParams.get("period"));
  const page = Math.max(0, parseInt(url.searchParams.get("page") || "0", 10) || 0);
  const typeParam = url.searchParams.get("task_type");

  const filters = {
    property_id: url.searchParams.get("property_id") || undefined,
    task_type: isTaskType(typeParam) ? typeParam : undefined,
    assigned_to: url.searchParams.get("assigned_to") || undefined,
  };
  // Every tab, and its count, uses the chosen period.
  const query = (forTab: Tab) => ({ ...filters, ...queryFor(forTab, today, period) });
  // A future period starts today: count the pending tasks of the last days it leaves out.
  const overdueQuery =
    periodRange(today, period)[0] >= today
      ? {
          ...filters,
          status: "pending" as const,
          scheduled_from: dayjs(today).subtract(OVERDUE_DAYS, "day").format(ISO),
          scheduled_to: dayjs(today).subtract(1, "day").format(ISO),
        }
      : null;

  try {
    const apiClient = await ApiClient.createAuthenticated(request, createApiConfig());
    const count = (forTab: Tab) =>
      apiClient.getTasks({ ...query(forTab), page: 0, size: 1 }).then((r) => r.data.total ?? 0);

    // Tab counts. The active tab's own count comes from its list call, except
    // "done", whose total is needed first to page newest-first.
    const countTabs = TABS.filter((t) => t !== tab || t === "done");
    const [propertiesResponse, overdue, ...countValues] = await Promise.all([
      apiClient.getProperties(),
      overdueQuery
        ? apiClient.getTasks({ ...overdueQuery, page: 0, size: 1 }).then((r) => r.data.total ?? 0)
        : Promise.resolve(0),
      ...countTabs.map(count),
    ]);
    const counts: Partial<Record<Tab, number>> = {};
    countTabs.forEach((t, i) => (counts[t] = countValues[i]));

    let tasks: Task[];
    let total: number;
    if (tab === "done") {
      // The API sorts by start ascending: read pages from the end so page 1 is the newest.
      total = counts.done ?? 0;
      const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
      const response = await apiClient.getTasks({ ...query(tab), page: Math.max(0, lastPage - page), size: PAGE_SIZE });
      tasks = response.data.tasks;
    } else {
      const response = await apiClient.getTasks({ ...query(tab), page, size: PAGE_SIZE });
      tasks = response.data.tasks;
      total = response.data.total ?? 0;
      counts[tab] = total;
    }

    const properties = propertiesResponse.data.properties;
    return {
      tasks,
      total,
      counts,
      tab,
      period,
      overdue,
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
      counts: {} as Partial<Record<Tab, number>>,
      tab,
      period,
      overdue: 0,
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

function isOverdue(task: Task, today: string): boolean {
  return task.status === "pending" && dateOf(task) < today;
}

function taskStatus(task: Task, today: string, t: TFn): { tone: StatusTone; label: string } {
  switch (task.status) {
    case "completed":
      return { tone: "success", label: t("tasksList.status.completed") };
    case "in_progress":
      return { tone: "accent", label: t("tasksList.status.inProgress") };
    default:
      return isOverdue(task, today)
        ? { tone: "warning", label: t("tasksList.status.overdue") }
        : { tone: "neutral", label: t("tasksList.status.pending") };
  }
}

/** Pending/today groups: Vencidas, Hoy, Mañana, Resto de la semana, Más adelante. */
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
    if (date < today) group = make("overdue", "tasksList.group.overdue", { tone: "warning" });
    else if (date === today) group = make("today", "tasksList.group.today", { tone: "accent" });
    else if (date === tomorrow) group = make("tomorrow", "tasksList.group.tomorrow");
    else if (!dayjs(date).isAfter(sunday, "day"))
      group = make("restOfWeek", "tasksList.group.restOfWeek", { range: [todayD.add(2, "day"), sunday] as [Dayjs, Dayjs] });
    else group = make("later", "tasksList.group.later");
    group.items.push(task);
  }
  return ["overdue", "today", "tomorrow", "restOfWeek", "later"].flatMap((key) => (groups[key] ? [groups[key]] : []));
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
  const status = taskStatus(task, today, t);
  const date = dateOf(task);
  const overdue = isOverdue(task, today);
  const duration = durationLabel(task, t);
  const completed = task.status === "completed";

  return (
    <ListRow onOpen={onOpen} label={`${typeLabel(task, t)} · ${task.property?.name ?? ""}`}>
      <DateTile date={dayjs(date)} tone={overdue ? "warning" : date === today ? "accent" : undefined} lang={lang} />
      <div className={classes.main}>
        <div className={classes.titleLine}>
          <TypeIcon type={task.task_type} />
          <span className={classes.rowTitle}>{typeLabel(task, t)}</span>
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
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
        {/* Reassignment lives in the task details panel (crew assignment section), as in the Agenda.
            TODO(tasks): add "Marcar como hecha" once the API can complete a task that hasn't
            been started (POST /tasks/{id}/complete requires status in_progress today). */}
        {!completed && <RowAction onClick={onOpen}>{t("timeline.actions.reassign")}</RowAction>}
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
              <th>{t("tasksList.col.status")}</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const status = taskStatus(task, today, t);
              return (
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
                  <td>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                  </td>
                </tr>
              );
            })}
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
  const { tasks, total, counts, tab, period, overdue, today, page, hasProperties, properties, error } =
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

  const statusOptions = TABS.map((key) => ({ value: key, label: t(`tasksList.tab.${key}`), count: counts[key] ?? null }));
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
  const assignedTo = searchParams.get("assigned_to");
  const assigneeName = assignedTo ? tasks.find((task) => task.assigned_to === assignedTo)?.assigned_to_name : null;

  // Summary: "12 tareas · 2 vencidas".
  const overdueCount = tab === "pending" ? tasks.filter((task) => isOverdue(task, today)).length : 0;
  const summaryParts = [t("tasksList.count", { count: total })];
  if (overdueCount > 0) summaryParts.push(t("tasksList.overdueCount", { count: overdueCount }));

  const groups =
    tab === "done"
      ? groupByMonthDesc(tasks, dateOf)
      : tab === "all"
        ? [
            // Chronological, as the API pages them: earlier days by month, then Hoy, Mañana…
            ...groupByMonth(tasks.filter((task) => dateOf(task) < today), dateOf, "asc", "earlier-"),
            ...groupTasks(tasks.filter((task) => dateOf(task) >= today), today),
          ]
        : groupTasks(tasks, today);
  // Newest first in the table too when looking back.
  const tableTasks = tab === "done" ? [...tasks].sort((a, b) => b.from.localeCompare(a.from)) : tasks;

  const hasFilters = ["property_id", "task_type", "assigned_to"].some((k) => searchParams.has(k));
  const nothingAtAll = tab === "pending" && total === 0 && !hasFilters && !counts.today && !counts.done && !counts.all;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <Container fluid={true}>
      <ListPage actionsWidth={220}>
        <ListHeader
          title={t("tasks.title")}
          summary={hasProperties ? summaryParts.join(" · ") : undefined}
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
                {tab !== "today" && (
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
                )}
                <PillMenu
                  label={t("tasksList.tabsLabel")}
                  value={tab}
                  options={statusOptions}
                  // Switching status keeps the period and the other filters (the counts are for that period).
                  onChange={(value) => go({ tab: value === "pending" ? null : value })}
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
                {assignedTo && (
                  <Link
                    to={hrefWith({ assigned_to: null })}
                    className={classes.pill}
                    data-active
                    preventScrollReset
                    aria-label={t("tasksList.clearAssignee")}
                  >
                    <IconUser size={15} stroke={2} />
                    {assigneeName ?? t("tasksList.assignee")}
                    <IconX size={14} stroke={2} />
                  </Link>
                )}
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

            {overdue > 0 && (tab === "pending" || tab === "all") && (
              <p className={classes.notice} role="status">
                <IconAlertTriangle size={16} stroke={2} aria-hidden="true" />
                {t("tasksList.overdueNotice", { count: overdue })}
                <Link to={hrefWith({ tab: null, period: "last7d" })} preventScrollReset>
                  {t("tasksList.overdueNoticeAction")}
                  <IconChevronRight size={14} stroke={2.2} aria-hidden="true" />
                </Link>
              </p>
            )}

            {tasks.length === 0 ? (
              nothingAtAll ? (
                <ListEmpty
                  icon={<IconChecklist size={26} stroke={1.75} />}
                  title={t("tasksList.empty.none.title")}
                  text={t("tasksList.empty.none.text")}
                  action={{ label: t("tasks.create"), to: "/tasks/new" }}
                />
              ) : (
                <ListEmpty
                  icon={<IconChecklist size={26} stroke={1.75} />}
                  title={t(`tasksList.empty.${tab}.title`)}
                  text={hasFilters ? t("tasksList.empty.filtered") : t(`tasksList.empty.${tab}.text`)}
                />
              )
            ) : view === "table" ? (
              <>
                <div className={classes.hideOnPhone}>
                  <TasksTableView tasks={tableTasks} today={today} colorOf={colorOf} onOpen={openTask} />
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
