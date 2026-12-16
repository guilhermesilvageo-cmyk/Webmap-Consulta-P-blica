import { sqliteTable, text, real, integer, index } from "drizzle-orm/sqlite-core";

export const maps = sqliteTable("maps", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  lat: real("lat").notNull().default(-15.8),
  lng: real("lng").notNull().default(-47.9),
  zoom: integer("zoom").notNull().default(5),
  basemap: text("basemap").notNull().default("street"),
  active: integer("active").notNull().default(1),
  createdAt: text("created_at").notNull(),
}, t=>[index("maps_owner").on(t.owner)]);
export const layers = sqliteTable("layers", {
  id: text("id").primaryKey(),
  mapId: text("map_id").notNull().references(()=>maps.id,{onDelete:"cascade"}),
  name: text("name").notNull(),
  color: text("color").notNull().default("#247d94"),
  opacity: real("opacity").notNull().default(0.65),
  weight: real("weight").notNull().default(2),
  visible: integer("visible").notNull().default(1),
  kind: text("kind").notNull().default("vector"),
  url: text("url").notNull().default(""),
  serviceLayer: text("service_layer").notNull().default(""),
  featureCount: integer("feature_count").notNull().default(0),
  styleJson: text("style_json").notNull().default("{}"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
},t=>[index("layers_map").on(t.mapId)]);
export const points = sqliteTable("points", {
  id: text("id").primaryKey(),
  mapId: text("map_id").notNull().references(()=>maps.id,{onDelete:"cascade"}),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  category: text("category").notNull(),
  createdAt: text("created_at").notNull(),
},t=>[index("points_map").on(t.mapId)]);

export const presentationAccess = sqliteTable("presentation_access", {
  codeHash: text("code_hash").primaryKey(),
  owner: text("owner").notNull(),
  expiresAt: integer("expires_at").notNull(),
  sessionHash: text("session_hash").unique(),
}, t=>[index("presentation_owner").on(t.owner)]);
export const adminSessions=sqliteTable("admin_sessions",{
  sessionHash:text("session_hash").primaryKey(),
  expiresAt:integer("expires_at").notNull(),
  passwordTag:text("password_tag").notNull(),
});
export const loginAttempts=sqliteTable("login_attempts",{
  key:text("key").primaryKey(),
  count:integer("count").notNull(),
  windowStart:integer("window_start").notNull(),
});
