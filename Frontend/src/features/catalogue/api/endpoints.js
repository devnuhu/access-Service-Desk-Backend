import { z } from "zod";
import { defineEndpoint } from "../../../shared/lib/http/endpoint.js";

/** defaultPriority: 1 Low, 2 Medium, 3 High, 4 Critical (TicketPriority). */
export const PRIORITY = Object.freeze({
  Low: 1,
  Medium: 2,
  High: 3,
  Critical: 4,
});

export const PRIORITY_LABELS = Object.freeze({
  [PRIORITY.Low]: "Low",
  [PRIORITY.Medium]: "Medium",
  [PRIORITY.High]: "High",
  [PRIORITY.Critical]: "Critical",
});

const list = (schema) =>
  z
    .array(schema)
    .nullable()
    .transform((items) => items ?? []);

/** The categories the signed-in person handles, per unit (read-only). */
export const listMyCategories = defineEndpoint({
  method: "GET",
  path: "/api/catalogue/mine",
  response: list(
    z.object({
      unitId: z.string(),
      unitName: z.string(),
      departmentName: z.string(),
      categories: list(
        z.object({
          id: z.string(),
          name: z.string(),
          isActive: z.boolean(),
        }),
      ),
    }),
  ),
});

/**
 * What a requester chooses from when raising a ticket (FE-3): active departments with their active
 * categories. Categories have no extra form fields; the requester describes the request in the body.
 */
export const listCatalogue = defineEndpoint({
  method: "GET",
  path: "/api/catalogue/categories",
  response: z.array(
    z.object({
      departmentId: z.string(),
      code: z.string(),
      name: z.string(),
      categories: list(
        z.object({
          id: z.string(),
          name: z.string(),
          description: z.string().nullable(),
          defaultPriority: z.number().int(),
        }),
      ),
    }),
  ),
});

const suggestion = z.looseObject({
  categoryId: z.string(),
  categoryName: z.string(),
  description: z.string().nullable().optional().default(null),
  departmentId: z.string(),
  departmentName: z.string(),
});

/**
 * Quick picks for the requester home: `recent` what I raised in the last 90 days (up to 5, newest
 * first), `popular` the most raised in the last 30 days (up to 6). Active categories only.
 */
export const getCatalogueSuggestions = defineEndpoint({
  method: "GET",
  path: "/api/catalogue/suggestions",
  response: z.object({
    recent: list(suggestion),
    popular: list(suggestion),
  }),
});

/**
 * Suggested subject and description per category, for the raise form: only categories a requester
 * can choose that have a template, placeholders already filled in for the signed-in person.
 */
export const listCatalogueTemplates = defineEndpoint({
  method: "GET",
  path: "/api/catalogue/templates",
  response: list(
    z.object({
      categoryId: z.string(),
      subject: z.string().nullable(),
      descriptionHtml: z.string().nullable(),
    }),
  ),
});

/**
 * The old request form's two questions, used when the matrix cannot be loaded. Only older tickets
 * have answers (staff see "Requester said"); tickets now take their category's priority.
 */
export const IMPACT_FALLBACK = [
  { value: 1, label: "Just me", description: "" },
  { value: 2, label: "My team", description: "" },
  { value: 3, label: "My department", description: "" },
  { value: 4, label: "The whole company", description: "" },
];
export const URGENCY_FALLBACK = [
  { value: 1, label: "It can wait", description: "" },
  { value: 2, label: "Soon", description: "" },
  { value: 3, label: "Urgent", description: "" },
  { value: 4, label: "I cannot work", description: "" },
];

const choice = z.looseObject({
  value: z.number().int(),
  label: z.string(),
  description: z.string().nullable().optional(),
});

/** A priority matrix: the two questions with their wording, and all 16 cells (isDefault: not edited). */
export const priorityMatrixSchema = z.object({
  impacts: list(choice),
  urgencies: list(choice),
  cells: list(
    z.object({
      impact: z.number().int(),
      urgency: z.number().int(),
      priority: z.number().int(),
      isDefault: z.boolean(),
    }),
  ),
});

/** The request form's questions and the priority for every answer pair (anyone signed in). */
export const getPriorityMatrix = defineEndpoint({
  method: "GET",
  path: "/api/priority-matrix",
  response: priorityMatrixSchema,
});
