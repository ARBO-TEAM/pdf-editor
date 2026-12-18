import { useCallback, useMemo, useRef, useState } from "react";
import type { z } from "zod";

export type FieldErrors<T extends Record<string, unknown>> = Partial<
  Record<keyof T, string>
>;

export interface UseZodFormResult<T extends Record<string, unknown>> {
  values: T;
  fieldErrors: FieldErrors<T>;
  isValid: boolean;
  setField: <K extends keyof T>(field: K, value: T[K]) => void;
  setValues: (updater: T | ((prev: T) => T)) => void;
  reset: (nextValues?: T) => void;
}

function validateValues<T extends Record<string, unknown>>(
  schema: z.ZodType<T>,
  values: T,
): { fieldErrors: FieldErrors<T>; isValid: boolean } {
  const result = schema.safeParse(values);
  if (result.success) {
    return { fieldErrors: {}, isValid: true };
  }

  const fieldErrors: FieldErrors<T> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in fieldErrors)) {
      fieldErrors[key as keyof T] = issue.message;
    }
  }
  return { fieldErrors, isValid: false };
}

export function useZodForm<T extends Record<string, unknown>>(
  schema: z.ZodType<T>,
  initialValues: NoInfer<T>,
): UseZodFormResult<T> {
  const initialValuesRef = useRef(initialValues);
  const [values, setValuesState] = useState<T>(initialValues);

  const validation = useMemo(
    () => validateValues(schema, values),
    [schema, values],
  );

  const setField = useCallback(<K extends keyof T>(field: K, value: T[K]) => {
    setValuesState((prev) => ({
      ...prev,
      [field]: value,
    }));
  }, []);

  const setValues = useCallback((updater: T | ((prev: T) => T)) => {
    setValuesState(updater);
  }, []);

  const reset = useCallback((nextValues?: T) => {
    setValuesState(nextValues ?? initialValuesRef.current);
  }, []);

  return {
    values,
    fieldErrors: validation.fieldErrors,
    isValid: validation.isValid,
    setField,
    setValues,
    reset,
  };
}
