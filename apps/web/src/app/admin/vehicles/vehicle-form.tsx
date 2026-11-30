"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, type Resolver } from "react-hook-form";
import {
  createVehicleSchema,
  updateVehicleSchema,
  type CreateVehicleInput,
  type UpdateVehicleInput,
} from "@vkm/validators";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateInput, type VehicleDto } from "./vehicle-types";

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: {
      field?: string;
      issues?: Array<{ path: string; message: string }>;
    };
  };
}

interface VehicleFormProps {
  mode: "create" | "edit";
  initialVehicle?: VehicleDto;
  onSuccess: (vehicle: VehicleDto) => void;
  onCancel?: () => void;
}

const COPY = {
  regLabel: "Registration number",
  regHint: "Spaces are removed and letters are uppercased automatically.",
  nameLabel: "Vehicle name",
  brandLabel: "Brand",
  modelLabel: "Model",
  typeLabel: "Vehicle type",
  fuelLabel: "Fuel type",
  odometerLabel: "Initial odometer (km)",
  insuranceLabel: "Insurance expiry",
  pucLabel: "PUC expiry",
  mileageLabel: "Mileage method",
  photoLabel: "Require odometer photo on trip start and end",
  createButton: "Add vehicle",
  creatingButton: "Adding vehicle",
  saveButton: "Save changes",
  savingButton: "Saving changes",
  cancelButton: "Cancel",
  networkError: "Unable to reach the server. Check your connection and try again.",
} as const;

type FormValues = {
  registrationNo: string;
  name: string;
  brand: string;
  model: string;
  type: string;
  fuelType: string;
  initialOdometer: number;
  insuranceExpiry: string;
  pucExpiry: string;
  mileageMethod: "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO";
  requireOdometerPhoto: boolean;
};

export function VehicleForm({
  mode,
  initialVehicle,
  onSuccess,
  onCancel,
}: VehicleFormProps) {
  const [formError, setFormError] = React.useState<string | null>(null);

  const schema = mode === "create" ? createVehicleSchema : updateVehicleSchema;
  const resolver = zodResolver(
    schema as Parameters<typeof zodResolver>[0],
  ) as unknown as Resolver<FormValues>;

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver,
    defaultValues: {
      registrationNo: initialVehicle?.registrationNo ?? "",
      name: initialVehicle?.name ?? "",
      brand: initialVehicle?.brand ?? "",
      model: initialVehicle?.model ?? "",
      type: initialVehicle?.type ?? "",
      fuelType: initialVehicle?.fuelType ?? "",
      initialOdometer: initialVehicle?.initialOdometer ?? 0,
      insuranceExpiry: formatDateInput(initialVehicle?.insuranceExpiry ?? null),
      pucExpiry: formatDateInput(initialVehicle?.pucExpiry ?? null),
      mileageMethod: initialVehicle?.mileageMethod ?? "AUTO",
      requireOdometerPhoto: initialVehicle?.requireOdometerPhoto ?? false,
    },
  });

  async function onSubmit(values: FormValues) {
    setFormError(null);

    const url =
      mode === "create"
        ? "/api/v1/vehicles"
        : `/api/v1/vehicles/${initialVehicle!.id}`;
    const method = mode === "create" ? "POST" : "PATCH";

    const payload: CreateVehicleInput | UpdateVehicleInput =
      mode === "create"
        ? {
            registrationNo: values.registrationNo,
            name: values.name,
            brand: values.brand,
            model: values.model,
            type: values.type,
            fuelType: values.fuelType,
            initialOdometer: Number(values.initialOdometer),
            insuranceExpiry: values.insuranceExpiry || null,
            pucExpiry: values.pucExpiry || null,
            mileageMethod: values.mileageMethod,
            requireOdometerPhoto: values.requireOdometerPhoto,
          }
        : {
            registrationNo: values.registrationNo,
            name: values.name,
            brand: values.brand,
            model: values.model,
            type: values.type,
            fuelType: values.fuelType,
            insuranceExpiry: values.insuranceExpiry || null,
            pucExpiry: values.pucExpiry || null,
            mileageMethod: values.mileageMethod,
            requireOdometerPhoto: values.requireOdometerPhoto,
          };

    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json()) as { data?: VehicleDto } & ApiErrorPayload;
      if (!response.ok || !body.data) {
        const field = body.error?.details?.field;
        if (field && field in values) {
          setError(field as keyof FormValues, {
            type: "server",
            message: body.error?.message ?? "Invalid value",
          });
          return;
        }
        const issues = body.error?.details?.issues;
        if (issues && issues.length > 0) {
          for (const issue of issues) {
            if (issue.path in values) {
              setError(issue.path as keyof FormValues, {
                type: "server",
                message: issue.message,
              });
            }
          }
          return;
        }
        setFormError(body.error?.message ?? COPY.networkError);
        return;
      }

      onSuccess(body.data);
    } catch {
      setFormError(COPY.networkError);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      {formError && (
        <div
          role="alert"
          className="rounded-input border border-brake bg-sheet px-3 py-2.5 text-14 font-medium text-brake"
        >
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          id={`${mode}-registrationNo`}
          label={COPY.regLabel}
          hint={COPY.regHint}
          required
          {...(errors.registrationNo?.message !== undefined
            ? { error: errors.registrationNo.message }
            : {})}
        >
          <Input
            type="text"
            placeholder="KL01AB1234"
            disabled={isSubmitting}
            {...register("registrationNo")}
          />
        </Field>

        <Field
          id={`${mode}-name`}
          label={COPY.nameLabel}
          required
          {...(errors.name?.message !== undefined ? { error: errors.name.message } : {})}
        >
          <Input
            type="text"
            placeholder="Kochi Cargo 1"
            disabled={isSubmitting}
            {...register("name")}
          />
        </Field>

        <Field
          id={`${mode}-brand`}
          label={COPY.brandLabel}
          required
          {...(errors.brand?.message !== undefined ? { error: errors.brand.message } : {})}
        >
          <Input type="text" placeholder="Tata" disabled={isSubmitting} {...register("brand")} />
        </Field>

        <Field
          id={`${mode}-model`}
          label={COPY.modelLabel}
          required
          {...(errors.model?.message !== undefined ? { error: errors.model.message } : {})}
        >
          <Input type="text" placeholder="Ace Gold" disabled={isSubmitting} {...register("model")} />
        </Field>

        <Field
          id={`${mode}-type`}
          label={COPY.typeLabel}
          required
          {...(errors.type?.message !== undefined ? { error: errors.type.message } : {})}
        >
          <Input type="text" placeholder="LCV" disabled={isSubmitting} {...register("type")} />
        </Field>

        <Field
          id={`${mode}-fuelType`}
          label={COPY.fuelLabel}
          required
          {...(errors.fuelType?.message !== undefined
            ? { error: errors.fuelType.message }
            : {})}
        >
          <Input
            type="text"
            placeholder="DIESEL"
            disabled={isSubmitting}
            {...register("fuelType")}
          />
        </Field>

        {mode === "create" && (
          <Field
            id={`${mode}-initialOdometer`}
            label={COPY.odometerLabel}
            required
            {...(errors.initialOdometer?.message !== undefined
              ? { error: errors.initialOdometer.message }
              : {})}
          >
            <Input
              type="number"
              min={0}
              step={1}
              disabled={isSubmitting}
              {...register("initialOdometer", { valueAsNumber: true })}
            />
          </Field>
        )}

        <Field
          id={`${mode}-mileageMethod`}
          label={COPY.mileageLabel}
          {...(errors.mileageMethod?.message !== undefined
            ? { error: errors.mileageMethod.message }
            : {})}
        >
          <Controller
            control={control}
            name="mileageMethod"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange} disabled={isSubmitting}>
                <SelectTrigger id={`${mode}-mileageMethod`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUTO">Auto (best available)</SelectItem>
                  <SelectItem value="FULL_TO_FULL">Full to full</SelectItem>
                  <SelectItem value="RESERVE_TO_RESERVE">Reserve to reserve</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </Field>

        <Field
          id={`${mode}-insuranceExpiry`}
          label={COPY.insuranceLabel}
          {...(errors.insuranceExpiry?.message !== undefined
            ? { error: errors.insuranceExpiry.message }
            : {})}
        >
          <Input type="date" disabled={isSubmitting} {...register("insuranceExpiry")} />
        </Field>

        <Field
          id={`${mode}-pucExpiry`}
          label={COPY.pucLabel}
          {...(errors.pucExpiry?.message !== undefined ? { error: errors.pucExpiry.message } : {})}
        >
          <Input type="date" disabled={isSubmitting} {...register("pucExpiry")} />
        </Field>
      </div>

      <Controller
        control={control}
        name="requireOdometerPhoto"
        render={({ field }) => (
          <div className="flex items-center gap-2.5 pt-1">
            <Checkbox
              id={`${mode}-requireOdometerPhoto`}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              disabled={isSubmitting}
            />
            <Label htmlFor={`${mode}-requireOdometerPhoto`} className="text-14 text-ink">
              {COPY.photoLabel}
            </Label>
          </div>
        )}
      />

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-rule pt-4">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={isSubmitting}>
            {COPY.cancelButton}
          </Button>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {mode === "create"
            ? isSubmitting
              ? COPY.creatingButton
              : COPY.createButton
            : isSubmitting
              ? COPY.savingButton
              : COPY.saveButton}
        </Button>
      </div>
    </form>
  );
}
