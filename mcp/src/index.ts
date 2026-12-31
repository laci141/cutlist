/* cutlist MCP server: stateless Streamable HTTP on a Cloudflare Worker. */
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import Cutlist from "../../src/lib.js";
import AppVersion from "../../src/version.js";
import { BOARDS, SETTINGS } from "./defaults";
import { buildFurniture, FURNITURE_TYPES, mergeBoards, planBoards } from "./plan";

interface Env {
  /** Secret path segment: the server answers only on /mcp/<MCP_KEY>. */
  MCP_KEY?: string;
  /** "true" opens /mcp to everyone. */
  PUBLIC?: string;
}

const size = z.number().positive().max(20000);

const boardsSchema = z
  .array(
    z.strictObject({
      id: z.string().min(1).max(40).describe("Board id; an existing id changes that board"),
      length: z.number().min(200).max(10000).optional().describe("mm, along the grain"),
      width: z.number().min(200).max(10000).optional().describe("mm"),
      thickness: z.number().positive().max(100).optional().describe("mm"),
      grain: z.boolean().optional().describe("true: parts with a locked grain are not rotated"),
      trim: z.number().min(0).max(50).optional().describe("mm cut off each edge of this board"),
    }),
  )
  .max(20)
  .optional()
  .describe(`Changed or new boards. Defaults: ${BOARDS.map((b) => `${b.id} ${b.length}x${b.width}x${b.thickness}`).join(", ")}`);

const common = {
  boards: boardsSchema,
  kerf: z.number().min(0).max(20).optional().describe(`Saw kerf in mm (default ${SETTINGS.kerf})`),
  trim: z.number().min(0).max(50).optional().describe(`Edge trim in mm (default ${SETTINGS.trim})`),
  include_layout: z.boolean().default(false).describe("Also return the position of every piece on every sheet"),
};

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });

function createServer(): McpServer {
  const server = new McpServer({ name: "cutlist-mcp-server", version: AppVersion.VERSION });

  server.registerTool(
    "cutlist_optimize",
    {
      title: "Optimize a cut list",
      description:
        "Plans guillotine (panel saw) cuts for rectangular parts on stock boards. Returns sheets needed and utilization per board; " +
        "set include_layout for piece positions. All sizes in mm. Use cutlist_build_furniture when the user describes furniture instead of parts.",
      inputSchema: z.strictObject({
        parts: z
          .array(
            z.strictObject({
              name: z.string().min(1).max(80),
              length: size.describe("mm, along the grain"),
              width: size.describe("mm, across the grain"),
              qty: z.number().int().min(1).max(500).default(1),
              grain: z.boolean().default(false).describe("true: keep the grain direction on grained boards"),
              board: z.string().max(40).default("carcass").describe("Board id"),
            }),
          )
          .min(1)
          .max(200),
        ...common,
      }),
      annotations,
    },
    async ({ parts, boards, kerf, trim, include_layout }) => {
      const plans = planBoards(
        parts.map(({ board, ...p }) => ({ ...p, material: board })),
        mergeBoards(boards),
        { ...(kerf !== undefined ? { kerf } : {}), ...(trim !== undefined ? { trim } : {}) },
        include_layout,
      );
      return json({ plans });
    },
  );

  server.registerTool(
    "cutlist_list_furniture",
    {
      title: "List furniture templates",
      description: "Lists the furniture types cutlist_build_furniture can build, with their category and default size in mm.",
      annotations,
    },
    async () =>
      json({
        furniture: FURNITURE_TYPES.map((type) => {
          const d = Cutlist.CABINET_DEFAULTS[type];
          return {
            type, category: Cutlist.categoryOf(type), width: d.width, height: d.height, depth: d.depth,
            shelves: d.shelves, doors: d.doors, drawers: d.drawers,
          };
        }),
      }),
  );

  server.registerTool(
    "cutlist_build_furniture",
    {
      title: "Build furniture",
      description:
        "Builds cabinets and furniture from templates: parts, hardware, edge banding and one combined cutting plan. " +
        "open_in_app is a link that opens exactly this furniture in the web app in 3D, editable, with SketchUp and STL export: always give it to the user as a clickable link, complete and unchanged. " +
        "Sizes are outer sizes in mm; omitted fields use the template defaults (see cutlist_list_furniture). " +
        "For a bed, width and depth are the mattress size and height is the top of the frame. " +
        'Example: units=[{type:"base",width:600},{type:"wall",width:800,doors:2}].',
      inputSchema: z.strictObject({
        units: z
          .array(
            z.strictObject({
              type: z.enum(FURNITURE_TYPES as [string, ...string[]]),
              name: z.string().min(1).max(60).optional(),
              qty: z.number().int().min(1).max(20).default(1),
              width: z.number().min(100).max(5000).optional(),
              height: z.number().min(100).max(3000).optional(),
              depth: z.number().min(100).max(2500).optional(),
              shelves: z.number().int().min(0).max(12).optional(),
              doors: z.number().int().min(0).max(4).optional(),
              drawers: z.number().int().min(0).max(8).optional(),
              leg_height: z.number().min(0).max(300).optional().describe("mm; 0 means no legs"),
              leg_min: z.number().min(0).max(300).optional().describe("Lowest setting of the adjustable legs, mm"),
              leg_max: z.number().min(1).max(300).optional().describe("Highest setting of the adjustable legs, mm"),
              height_includes_legs: z.boolean().optional().describe("true: height is the total with legs; default: carcass only"),
              drawer_position: z.enum(["top", "bottom"]).optional().describe("Doors and drawers in one unit: drawers above or below the doors (default: above in kitchen floor units, else below)"),
              drawer_part_height: z.number().min(80).max(3000).optional().describe("Doors and drawers in one unit: height of the whole drawer part, mm (default 200 per drawer)"),
              handle_type: z.enum(["none", "knob", "bar"]).optional(),
              handle_position: z.enum(["edge", "middle"]).optional().describe("middle: at half height of each door and drawer front; default: near the edge"),
              headboard_height: z.number().min(100).max(2000).optional().describe("Beds only, mm from the floor"),
              drawer_system: z.enum(["none", ...(Object.keys(Cutlist.DRAWER_SYSTEMS) as string[])]).optional().describe("Blum drawer system"),
              leg_type: z.enum(Cutlist.LEG_TYPES as [string, ...string[]]).optional().describe("Tables only"),
              bed_storage: z.enum(Cutlist.BED_STORAGE as [string, ...string[]]).optional().describe("Beds only"),
              worktop: z.boolean().optional().describe("Add a worktop (floor kitchen units)"),
            }),
          )
          .min(1)
          .max(20),
        ...common,
      }),
      annotations,
    },
    async ({ units, boards, kerf, trim, include_layout }) =>
      json(
        await buildFurniture(
          units,
          mergeBoards(boards),
          { ...(kerf !== undefined ? { kerf } : {}), ...(trim !== undefined ? { trim } : {}) },
          include_layout,
        ),
      ),
  );

  return server;
}

const handler = createMcpHandler(createServer);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    // fail closed: without a key and without PUBLIC nothing is served
    const open = env.PUBLIC === "true" && pathname === "/mcp";
    const keyed = Boolean(env.MCP_KEY) && pathname === `/mcp/${env.MCP_KEY}`;
    if (!open && !keyed) return new Response("Not found", { status: 404 });
    return handler.fetch(request);
  },
};
