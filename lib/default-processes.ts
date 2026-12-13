import type { ProjectKind } from "./projects";
import type { RuleAction, RuleConditions, RuleTrigger } from "./rules/types";

export type ProcessSeed = {
  name: string;
  kind: ProjectKind;
  description: string;
  stages: {
    name: string;
    tasks: { title: string; priority?: "low" | "medium" | "high"; dueOffsetDays?: number }[];
  }[];
  rules?: { name: string; trigger: RuleTrigger; conditions?: RuleConditions; actions: RuleAction[] }[];
};

/** Starter processes, added once for a new account. Edit or delete them freely. */
export const DEFAULT_PROCESSES: ProcessSeed[] = [
  {
    name: "SaaS product",
    kind: "product",
    description: "From an idea to a product people pay for.",
    stages: [
      {
        name: "Idea",
        tasks: [
          { title: "Write the problem in one sentence", dueOffsetDays: 2 },
          { title: "List 3 competitors and what they miss", dueOffsetDays: 4 },
        ],
      },
      {
        name: "Validate",
        tasks: [
          { title: "Talk to 5 potential users", priority: "high", dueOffsetDays: 7 },
          { title: "Landing page with a waitlist", dueOffsetDays: 10 },
          { title: "Decide: build, change or drop", priority: "high", dueOffsetDays: 14 },
        ],
      },
      {
        name: "MVP",
        tasks: [
          { title: "Scope the smallest useful version", priority: "high", dueOffsetDays: 3 },
          { title: "Build the core flow", dueOffsetDays: 21 },
          { title: "Auth, billing and emails", dueOffsetDays: 28 },
        ],
      },
      {
        name: "Beta",
        tasks: [
          { title: "Invite the waitlist", dueOffsetDays: 3 },
          { title: "Collect feedback and fix blockers", dueOffsetDays: 14 },
          { title: "Set pricing", priority: "high", dueOffsetDays: 14 },
        ],
      },
      {
        name: "Launch",
        tasks: [
          { title: "Launch post and video", dueOffsetDays: 5 },
          { title: "Analytics and error tracking live", priority: "high", dueOffsetDays: 3 },
          { title: "Announce on every channel", dueOffsetDays: 7 },
        ],
      },
      {
        name: "Grow",
        tasks: [
          { title: "Weekly metrics review" },
          { title: "One acquisition experiment a month" },
        ],
      },
    ],
    rules: [
      {
        name: "Finished stage moves on",
        trigger: { type: "stage.tasks_done" },
        actions: [
          { type: "move_stage", to: "next" },
          { type: "notify", title: "{project} moved to {stage}", body: "Every task in the previous stage is done." },
        ],
      },
      {
        name: "First income starts growth",
        trigger: { type: "revenue.added" },
        conditions: { statuses: ["planning"] },
        actions: [{ type: "set_status", status: "in_progress" }],
      },
      {
        name: "Deadline warning",
        trigger: { type: "date.deadline_within", days: 7 },
        actions: [{ type: "notify", title: "{project} is due in a week" }],
      },
      {
        name: "Budget alert",
        trigger: { type: "metric.spend_over_budget", pct: 80 },
        actions: [{ type: "notify", title: "{project} has used 80% of its budget" }],
      },
    ],
  },
  {
    name: "Business goal",
    kind: "ops",
    description: "Any business or personal goal: define it, plan it, do it, review it.",
    stages: [
      {
        name: "Define",
        tasks: [
          { title: "Write the outcome and how you'll measure it", priority: "high", dueOffsetDays: 2 },
          { title: "Set a deadline and a budget", dueOffsetDays: 2 },
        ],
      },
      {
        name: "Plan",
        tasks: [
          { title: "Break it into milestones", dueOffsetDays: 3 },
          { title: "List what you need: tools, people, money", dueOffsetDays: 5 },
        ],
      },
      { name: "Execute", tasks: [{ title: "Weekly progress check" }] },
      {
        name: "Review",
        tasks: [
          { title: "What worked, what didn't", dueOffsetDays: 3 },
          { title: "Decide the next step", dueOffsetDays: 5 },
        ],
      },
    ],
    rules: [
      {
        name: "Finished stage moves on",
        trigger: { type: "stage.tasks_done" },
        actions: [{ type: "move_stage", to: "next" }],
      },
      {
        name: "Starting the work",
        trigger: { type: "stage.entered", stage: "Execute" },
        actions: [{ type: "set_status", status: "in_progress" }],
      },
      {
        name: "Monday check-in",
        trigger: { type: "date.schedule", weekday: 1 },
        conditions: { statuses: ["in_progress"] },
        actions: [{ type: "notify", title: "Weekly check on {project}", body: "Where is it, and what's the next step?" }],
      },
    ],
  },
  {
    name: "Client delivery",
    kind: "client",
    description: "Delivering a won lead: kickoff to support. Won leads start on this process.",
    stages: [
      {
        name: "Kickoff",
        tasks: [
          { title: "Collect content, access and brand assets", priority: "high", dueOffsetDays: 3 },
          { title: "Confirm scope and timeline with the client", dueOffsetDays: 2 },
        ],
      },
      {
        name: "Design",
        tasks: [
          { title: "Wireframes", dueOffsetDays: 5 },
          { title: "Mockups approved by the client", priority: "high", dueOffsetDays: 10 },
        ],
      },
      {
        name: "Build",
        tasks: [
          { title: "Set up repo, staging and hosting", dueOffsetDays: 2 },
          { title: "Build the pages and features", dueOffsetDays: 21 },
        ],
      },
      {
        name: "Review",
        tasks: [
          { title: "Client review round", dueOffsetDays: 5 },
          { title: "Fix the feedback", dueOffsetDays: 8 },
        ],
      },
      {
        name: "Deliver",
        tasks: [
          { title: "Go live", priority: "high", dueOffsetDays: 2 },
          { title: "Hand over access and a short guide", dueOffsetDays: 3 },
          { title: "Send the final invoice", priority: "high", dueOffsetDays: 3 },
        ],
      },
      { name: "Support", tasks: [{ title: "Check in after 2 weeks", dueOffsetDays: 14 }] },
    ],
    rules: [
      {
        name: "Deposit paid starts the work",
        trigger: { type: "invoice.paid" },
        conditions: { statuses: ["planning", "on_hold"] },
        actions: [
          { type: "set_status", status: "in_progress" },
          { type: "notify", title: "{project} is paid: work starts", body: "The invoice was paid in full, so the project is now in progress." },
        ],
      },
      {
        name: "Delivered after the final payment",
        trigger: { type: "invoice.paid" },
        conditions: { stage: "Deliver" },
        actions: [{ type: "move_stage", to: "Support" }],
      },
      {
        name: "Quiet project",
        trigger: { type: "date.no_activity", days: 7 },
        conditions: { statuses: ["in_progress"] },
        actions: [{ type: "notify", title: "No activity on {project} for a week" }],
      },
    ],
  },
];
