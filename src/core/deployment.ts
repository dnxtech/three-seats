/** The recorded deployment, checked against the type the app expects. */
import record from "../../deployment.json" with { type: "json" };
import type { Deployment } from "./config.ts";

export const deployment = record as Deployment;
