import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { acceptancePlan } from "./acceptance-plan.mjs";
import { startFromFirstVisit } from "../e2e/retained-profile.ts";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const required: string[] = JSON.parse(
	readFileSync(resolve(web, "e2e/acceptance-inventory.json"), "utf8"),
);

test("the 24 required cases stay fixed and each phase adds exactly one retained-profile case", () => {
	assert.equal(required.length, 24);
	assert(required.every((id) => /^(desktop|mobile)::/.test(id)));
	const baseline = acceptancePlan("baseline");
	const repeat = acceptancePlan("restart-verified");
	assert.deepEqual(baseline.projects, ["desktop", "mobile", "retained-seed"]);
	assert.deepEqual(repeat.projects, ["retained-reopen", "desktop", "mobile"]);
	for (const plan of [baseline, repeat]) {
		assert.equal(plan.inventory.length, 25);
		assert(required.every((id) => plan.inventory.includes(id)));
	}
	assert.equal(
		baseline.inventory.filter((id) => id.startsWith("retained-seed::")).length,
		1,
	);
	assert.equal(
		repeat.inventory.filter((id) => id.startsWith("retained-reopen::")).length,
		1,
	);
});

test("an unknown, missing or inherited phase refuses", () => {
	for (const phase of [undefined, null, "", "Baseline", "rollout", "toString", "__proto__"])
		assert.throws(() => acceptancePlan(phase), /lifecycle phase/);
});

test("Playwright collects exactly each phase's inventory without a browser", () => {
	for (const phase of ["baseline", "restart-verified"]) {
		const plan = acceptancePlan(phase);
		const run = spawnSync(
			process.execPath,
			[
				"node_modules/playwright/cli.js",
				"test",
				"--list",
				...plan.projects.map((name) => `--project=${name}`),
			],
			{
				cwd: web,
				encoding: "utf8",
				env: {
					PATH: "/usr/bin:/bin",
					E2E_MODE: "hosted-diagnostic",
					// An explicit loopback URL keeps the managed webServer disabled.
					E2E_BASE_URL: "http://127.0.0.1:4173",
				},
			},
		);
		assert.equal(run.status, 0, run.stderr);
		const collected = run.stdout.split("\n").flatMap((line) => {
			const project = /^\s+\[([a-z-]+)\]/.exec(line)?.[1];
			return project ? [`${project}::${line.trim().split(" › ").at(-1)}`] : [];
		});
		assert.deepEqual(collected.sort(), [...plan.inventory].sort());
	}
});

/** The visible states of Icdex that the helper relies on: src/main.ts boot() and src/views/about.ts. */
function app(stored: boolean, { confirmWorks = true } = {}) {
	const log: string[] = [];
	let view = "blank";
	let accept: ((dialog: { accept(): void }) => void) | undefined;
	const shown = (name: string) => () =>
		name === "setup" ? view === "setup" : view === "about";
	const locator = (names: string[]): any => ({
		or: (other: any) => locator([...names, ...other.names]),
		names,
		isVisible: async () => names.some((name) => shown(name)()),
		waitFor: async () => {
			if (!names.some((name) => shown(name)()))
				throw new Error(`timeout waiting for ${names.join("|")} in ${view}`);
		},
		click: async () => {
			log.push(`click ${names.join("|")}`);
			let confirmed = false;
			accept?.({ accept: () => (confirmed = confirmWorks) });
			if (confirmed) {
				stored = false;
				view = "setup";
			}
		},
	});
	const page: any = {
		goto: async (url: string) => {
			log.push(`goto ${url}`);
			view = url === "about:blank" ? "blank" : stored ? "about" : "setup";
		},
		getByRole: (role: string, { name }: { name: string }) =>
			locator([
				role === "heading" && name === "Setting up ICD-11 search"
					? "setup"
					: role === "button" && name === "Clear local data"
						? "clear"
						: `unknown ${role} ${name}`,
			]),
		once: (event: string, handler: any) => {
			assert.equal(event, "dialog");
			accept = handler;
		},
	};
	return { page, log, stored: () => stored, view: () => view };
}

test("a profile with stored data returns to the first visit through the visible Clear control", async () => {
	const a = app(true);
	await startFromFirstVisit(a.page);
	assert.equal(a.stored(), false);
	assert.deepEqual(a.log, ["goto /about", "click clear", "goto about:blank"]);
});

test("a profile without stored data is left alone", async () => {
	const a = app(false);
	await startFromFirstVisit(a.page);
	assert.deepEqual(a.log, ["goto /about", "goto about:blank"]);
});

test("a clear that does not visibly return to setup refuses instead of starting the case", async () => {
	const a = app(true, { confirmWorks: false });
	await assert.rejects(startFromFirstVisit(a.page), /timeout waiting for setup/);
	assert.equal(a.stored(), true);
	assert.equal(a.view(), "about");
});
