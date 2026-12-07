import {ApiClient, createApiConfig, handleApiError} from "~/lib/api-client";
import {Link, redirect, useActionData, useLoaderData, useNavigate, useNavigation} from "react-router";
import {Container} from "@mantine/core";
import {IconAlertCircle, IconArrowLeft, IconPlus} from "@tabler/icons-react";
import dayjs from "dayjs";
import "dayjs/locale/es";
import type {Route} from "./+types/new";
import {ContentHeader} from "~/components/content-header";
import {useState, type FormEvent} from "react";
import type {TaskType} from "~/types/tasks";
import {useTranslation} from "react-i18next";
import {FormCard, FormSummary, StickyFormActions} from "~/components/form-kit";
import {
    emptyTaskFormValues,
    pickerToIso,
    TASK_FIELD_IDS,
    TaskFormFields,
    taskDurationMinutes,
    type TaskFormField,
    type TaskFormValues,
} from "~/components/task-form-fields";

export async function loader({request}: Route.LoaderArgs) {
    try {
        const apiClient = await ApiClient.createAuthenticated(
            request,
            createApiConfig(),
        );
        const propertiesResponse = await apiClient.getProperties();

        return {
            properties: propertiesResponse.data.properties,
            error: null,
        };
    } catch (error) {
        const apiError = handleApiError(error);
        return {properties: [], error: apiError.message};
    }
}

export async function action({request}: Route.ActionArgs) {
    let formData: FormData;
    try {
        formData = await request.formData();
    } catch {
        // Malformed or interrupted post: show the generic error inline.
        return {errorKey: "tasksNew.submitError", apiCode: null};
    }

    const propertyId = formData.get("propertyId") as string;
    const taskType = formData.get("taskType") as TaskType;
    const assignedTo = formData.get("assignedTo") as string | null;
    const fromValue = formData.get("from") as string;
    const toValue = formData.get("to") as string;
    const notes = formData.get("notes") as string | null;

    // The client validates first; these guard against requests that skip it.
    if (!propertyId || !taskType || !fromValue || !toValue) {
        return {errorKey: "tasksNew.validateRequired", apiCode: null};
    }
    if (!assignedTo) {
        return {errorKey: "tasksNew.validateAssignee", apiCode: null};
    }

    try {
        const apiClient = await ApiClient.createAuthenticated(
            request,
            createApiConfig(),
        );

        await apiClient.createTask({
            property_id: propertyId,
            task_type: taskType,
            assigned_to: assignedTo,
            from: pickerToIso(fromValue),
            to: pickerToIso(toValue),
            notes: notes?.trim() || undefined,
        });

        return redirect(`/tasks`);
    } catch (error) {
        const apiCode = handleApiError(error).code ?? null;
        return {errorKey: null, apiCode};
    }
}

function FormError({message}: {message: string}) {
    return (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
            <IconAlertCircle size={18} className="mt-0.5 shrink-0 text-red-500"/>
            <span className="leading-snug">{message}</span>
        </div>
    );
}

const FIELD_ORDER: TaskFormField[] = ["taskType", "propertyId", "from", "to", "assignedTo"];
const PICKER_FORMAT = "YYYY-MM-DD HH:mm:ss";

export default function NewTask() {
    const {properties, error: loaderError} = useLoaderData<typeof loader>();
    const actionData = useActionData<typeof action>();
    const navigation = useNavigation();
    const navigate = useNavigate();
    const isSubmitting = navigation.state === "submitting";
    const {t, i18n} = useTranslation();
    const lang = i18n.language?.startsWith("es") ? "es" : "en";

    const [values, setValues] = useState<TaskFormValues>(() =>
        // Preselect the property when there is only one.
        emptyTaskFormValues(undefined, properties.length === 1 ? properties[0].id : null),
    );
    const [errors, setErrors] = useState<Partial<Record<TaskFormField, string>>>({});

    const handleChange = (patch: Partial<TaskFormValues>) => {
        setValues((v) => ({...v, ...patch}));
        // Clear the errors of the fields that just changed.
        setErrors((prev) => {
            const touched = Object.keys(patch).filter((k) => prev[k as TaskFormField]);
            if (touched.length === 0) return prev;
            const next = {...prev};
            for (const k of touched) delete next[k as TaskFormField];
            return next;
        });
    };

    const focusField = (field: TaskFormField) => {
        const el = document.getElementById(TASK_FIELD_IDS[field]);
        if (!el) return;
        el.scrollIntoView({behavior: "smooth", block: "center"});
        requestAnimationFrame(() => el.focus({preventScroll: true}));
    };

    const validate = (): Partial<Record<TaskFormField, string>> => {
        const next: Partial<Record<TaskFormField, string>> = {};
        if (!values.taskType) next.taskType = t("tasksNew.validate.type");
        if (!values.propertyId) next.propertyId = t("tasksNew.validate.property");
        if (!values.from) next.from = t("tasksNew.validate.from");
        if (!values.to) next.to = t("tasksNew.validate.to");
        else if (values.from && (taskDurationMinutes(values.from, values.to) ?? 0) <= 0) {
            next.to = t("tasksNew.validate.toAfter");
        }
        if (values.propertyId && !values.assignedTo) next.assignedTo = t("tasksNew.validateAssignee");
        return next;
    };

    const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
        const next = validate();
        setErrors(next);
        const first = FIELD_ORDER.find((f) => next[f]);
        if (first) {
            e.preventDefault();
            focusField(first);
        }
    };

    const apiMessage = (() => {
        if (!actionData) return null;
        if (actionData.errorKey) return t(actionData.errorKey);
        const key = actionData.apiCode ? `tasksNew.error.${actionData.apiCode}` : null;
        return key && t(key) !== key ? t(key) : t("tasksNew.submitError");
    })();

    if (loaderError) {
        return (
            <Container fluid={true}>
                <Link to="/tasks" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600">
                    <IconArrowLeft size={16}/>
                    {t("tasksNew.backToTasks")}
                </Link>
                <div className="mt-4">
                    <FormError message={t("tasksNew.loadError")}/>
                </div>
            </Container>
        );
    }

    const propertyOptions = properties.map((p) => ({id: p.id, name: p.name}));
    const propertyName = properties.find((p) => p.id === values.propertyId)?.name;
    const typeLabel = values.taskType ? t(`tasks.type.${values.taskType}`) : undefined;
    const when = (() => {
        if (!values.from) return undefined;
        const from = dayjs(values.from, PICKER_FORMAT).locale(lang);
        if (!values.to) return from.format("D MMM · HH:mm");
        const to = dayjs(values.to, PICKER_FORMAT).locale(lang);
        return from.isSame(to, "day")
            ? `${from.format("D MMM · HH:mm")}–${to.format("HH:mm")}`
            : `${from.format("D MMM HH:mm")} – ${to.format("D MMM HH:mm")}`;
    })();
    const summaryParts = [propertyName, when].filter((p): p is string => Boolean(p));

    return (
        <Container fluid={true}>
            <ContentHeader
                breadcrumbs={[
                    {title: t("nav.tasks"), href: "/tasks"},
                    {title: t("tasksNew.breadcrumb"), href: "#"},
                ]}
                subtitle={t("tasksNew.subtitle")}
            />

            <FormCard method="post" onSubmit={handleSubmit}>
                {apiMessage && <FormError message={apiMessage}/>}

                <TaskFormFields
                    variant="sections"
                    properties={propertyOptions}
                    values={values}
                    onChange={handleChange}
                    errors={errors}
                />

                <StickyFormActions
                    hint={<FormSummary strong={typeLabel} parts={summaryParts}/>}
                    cancelLabel={t("tasksNew.cancel")}
                    onCancel={() => navigate("/tasks")}
                    submitLabel={t("tasksNew.create")}
                    submittingLabel={t("tasksNew.creating")}
                    submitting={isSubmitting}
                    submitIcon={<IconPlus size={18} stroke={2.25}/>}
                />
            </FormCard>
        </Container>
    );
}
