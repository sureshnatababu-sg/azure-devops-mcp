import { z } from "zod";

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function registerTools(server, ctx) {
  const { getApis } = ctx;

  server.tool(
    "query_work_items",
    "Run a WIQL query and return matching work item refs. Example: 'SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = \"Bug\" AND [System.State] <> \"Closed\"'.",
    { wiql: z.string(), project: z.string().optional(), top: z.number().int().positive().max(1000).optional() },
    async ({ wiql, project, top }) => {
      const { workItemTracking } = await getApis();
      const result = await workItemTracking.queryByWiql({ query: wiql }, project ? { project } : undefined, undefined, top ?? 200);
      return ok(result);
    }
  );

  server.tool(
    "get_work_item",
    "Get a single work item by ID, including all fields and optional relations.",
    {
      id: z.number().int().positive(),
      expand: z.enum(["all", "relations", "fields", "links", "none"]).optional(),
    },
    async ({ id, expand }) => {
      const { workItemTracking } = await getApis();
      const expandMap = { none: 0, relations: 1, fields: 2, links: 3, all: 4 };
      const item = await workItemTracking.getWorkItem(id, undefined, undefined, expand ? expandMap[expand] : 4);
      return ok(item);
    }
  );

  server.tool(
    "get_work_items_batch",
    "Get multiple work items by ID in one call (up to 200).",
    {
      ids: z.array(z.number().int().positive()).min(1).max(200),
      fields: z.array(z.string()).optional(),
    },
    async ({ ids, fields }) => {
      const { workItemTracking } = await getApis();
      const items = await workItemTracking.getWorkItems(ids, fields, undefined, fields ? undefined : 4);
      return ok(items);
    }
  );

  server.tool(
    "list_work_item_types",
    "List work item types defined in a project (Bug, Task, User Story, etc).",
    { project: z.string() },
    async ({ project }) => {
      const { workItemTracking } = await getApis();
      const types = await workItemTracking.getWorkItemTypes(project);
      return ok(types.map((t) => ({ name: t.name, referenceName: t.referenceName, description: t.description, color: t.color })));
    }
  );

  server.tool(
    "get_work_item_comments",
    "Get comments on a work item.",
    { project: z.string(), workItemId: z.number().int().positive(), top: z.number().int().positive().max(200).optional() },
    async ({ project, workItemId, top }) => {
      const { workItemTracking } = await getApis();
      const comments = await workItemTracking.getComments(project, workItemId, top ?? 50);
      return ok(comments);
    }
  );
}
