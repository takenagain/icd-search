import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
	constants,
	closeSync,
	fstatSync,
	lstatSync,
	openSync,
	readFileSync,
	realpathSync,
	statSync,
} from "node:fs";
import { hostname, userInfo } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

const APP = "icdex";
const ORIGIN = "https://icdex-ui.localhost:18443";
const LANE = "icdex-ui";
const HOME = userInfo().homedir;
const PLATFORM = join(HOME, ".local/share/selfhosted-k8s");
export const ALLOCATION_PATH = join(
	HOME,
	".local/share/icd-search/ui-allocation.json",
);
const digest = (bytes: Buffer | string) =>
	createHash("sha256").update(bytes).digest("hex");
const requireThat = (condition: unknown, field: string): void => {
	if (!condition) throw new Error(`${APP} admission refuses ${field}`);
};
type ObjectData = Record<string, any>;
export interface AppAllocation {
	schema: 1;
	app: typeof APP;
	invocationId: string;
	invocationHost: string;
	expiresAt: string;
	source: {
		directory: string;
		commit: string;
		tree: string;
		archiveSha256: string;
		catalogSha256: string;
		renderSha256: string;
	};
	namespace: { name: string; uid: string };
	pod: {
		name: string;
		uid: string;
		containers: { name: string; image: string; imageID: string }[];
	};
	service: { name: string; uid: string; port: number };
	endpoints: { name: string; uid: string };
	ingress: { name: string; uid: string };
	origin: typeof ORIGIN;
	overrideActive: false;
	pvcs: [];
	kubectl: { path: string; sha256: string };
	kubeconfig: string;
	context: "kind-selfhosted-dev";
	lease: {
		id: string;
		ownerPid: number;
		ownerStart: string;
		activePath: string;
	};
	profile: {
		directory: string;
		uid: number;
		device: number;
		inode: number;
		exclusiveInvocationId: string;
	};
	artifacts: {
		directory: string;
		temporaryDirectory: string;
		uid: number;
		device: number;
		inode: number;
	};
	browser: {
		executablePath: string;
		executableSha256: string;
		version: string;
		trustedCaFile: string;
		trustedCaSha256: string;
		tlsVerification: "normal";
	};
	lifecycle: {
		id: string;
		phase: "baseline" | "restart-verified";
		previousPodUid: string | null;
		profileDevice: number;
		profileInode: number;
	};
}
export function validateAllocation(
	value: unknown,
	now = Date.now(),
): AppAllocation {
	const a = value as AppAllocation;
	requireThat(a && a.schema === 1 && a.app === APP, "allocation schema/app");
	requireThat(
		a.origin === ORIGIN &&
			a.context === "kind-selfhosted-dev" &&
			a.kubeconfig === join(PLATFORM, "kubeconfig"),
		"origin/context/explicit kubeconfig",
	);
	requireThat(
		a.overrideActive === false && Array.isArray(a.pvcs) && a.pvcs.length === 0,
		"no override/no application PVCs",
	);
	requireThat(
		typeof a.invocationId === "string" &&
			/^[a-zA-Z0-9-]{8,100}$/.test(a.invocationId) &&
			a.invocationHost === hostname(),
		"invocation/host",
	);
	requireThat(
		Number.isFinite(Date.parse(a.expiresAt)) &&
			Date.parse(a.expiresAt) > now &&
			Date.parse(a.expiresAt) <= now + 60 * 60_000,
		"finite allocation deadline (at most 60 minutes)",
	);
	for (const ref of [a.namespace, a.pod, a.service, a.endpoints, a.ingress])
		requireThat(
			ref &&
				/^[a-z0-9][a-z0-9.-]{0,252}$/.test(ref.name) &&
				typeof ref.uid === "string" &&
				ref.uid.length > 0,
			"explicit native resource name/UID",
		);
	requireThat(
		a.namespace.name === LANE && a.endpoints.name === a.service.name,
		"reserved UI namespace/service Endpoints identity",
	);
	requireThat(
		a.source &&
			/^[a-f0-9]{40}$/.test(a.source.commit) &&
			/^[a-f0-9]{40}$/.test(a.source.tree),
		"source commit/tree",
	);
	for (const v of [
		a.source.archiveSha256,
		a.source.catalogSha256,
		a.source.renderSha256,
		a.kubectl?.sha256,
		a.browser?.executableSha256,
		a.browser?.trustedCaSha256,
	])
		requireThat(
			typeof v === "string" && /^[a-f0-9]{64}$/.test(v),
			"source/render/catalog/tool/browser/CA hashes",
		);
	requireThat(
		Array.isArray(a.pod.containers) &&
			a.pod.containers.length > 0 &&
			new Set(a.pod.containers.map((c) => c.name)).size ===
				a.pod.containers.length &&
			a.pod.containers.every(
				(c) =>
					/^[a-z0-9-]+$/.test(c.name) &&
					/@sha256:[a-f0-9]{64}$/.test(c.image) &&
					/^\S+sha256:[a-f0-9]{64}$/.test(c.imageID),
			),
		"exact container image and raw runtime imageID",
	);
	requireThat(
		a.lease &&
			Number.isSafeInteger(a.lease.ownerPid) &&
			a.lease.ownerPid > 1 &&
			/^\d+$/.test(a.lease.ownerStart) &&
			a.lease.activePath === join(PLATFORM, "state/host-heavy.json"),
		"canonical active lease/process identity",
	);
	requireThat(
		a.profile &&
			a.profile.uid === process.getuid?.() &&
			a.profile.exclusiveInvocationId === a.invocationId &&
			Number.isSafeInteger(a.profile.device) &&
			Number.isSafeInteger(a.profile.inode),
		"exclusive synthetic profile identity",
	);
	requireThat(
		a.artifacts &&
			a.artifacts.uid === a.profile.uid &&
			Number.isSafeInteger(a.artifacts.device) &&
			Number.isSafeInteger(a.artifacts.inode) &&
			a.artifacts.directory ===
				join(HOME, ".local/share/icd-search/ui-runs", a.invocationId) &&
			a.artifacts.temporaryDirectory === join(a.artifacts.directory, "tmp"),
		"private invocation artifact paths",
	);
	requireThat(
		a.browser.tlsVerification === "normal" &&
			typeof a.browser.version === "string" &&
			a.browser.version.length > 0,
		"normal TLS",
	);
	requireThat(
		a.lifecycle &&
			typeof a.lifecycle.id === "string" &&
			a.lifecycle.id.length > 0 &&
			["baseline", "restart-verified"].includes(a.lifecycle.phase) &&
			a.lifecycle.profileDevice === a.profile.device &&
			a.lifecycle.profileInode === a.profile.inode,
		"retained-profile lifecycle binding",
	);
	requireThat(
		a.lifecycle.phase === "baseline"
			? a.lifecycle.previousPodUid === null
			: typeof a.lifecycle.previousPodUid === "string" &&
					a.lifecycle.previousPodUid.length > 0 &&
					a.lifecycle.previousPodUid !== a.pod.uid,
		"restart pod transition",
	);
	for (const p of [
		a.source.directory,
		a.kubectl.path,
		a.profile.directory,
		a.browser.executablePath,
		a.browser.trustedCaFile,
	])
		requireThat(
			typeof p === "string" && isAbsolute(p) && resolve(p) === p,
			"canonical absolute paths",
		);
	const profileRelative = relative(
		join(HOME, ".local/share/icd-search/ui-profiles"),
		a.profile.directory,
	);
	requireThat(
		profileRelative !== "" &&
			!profileRelative.startsWith("..") &&
			!isAbsolute(profileRelative),
		"synthetic profile root",
	);
	requireThat(
		Number.isInteger(a.service.port) &&
			a.service.port > 0 &&
			a.service.port <= 65535,
		"service port",
	);
	return a;
}
// Native projections exclude Pod environment values and kubeconfig credentials.
export const POD_METADATA_TEMPLATE = `{"metadata":{"name":{{printf "%q" .metadata.name}},"uid":{{printf "%q" .metadata.uid}},"namespace":{{printf "%q" .metadata.namespace}},"deletionTimestamp":{{if .metadata.deletionTimestamp}}"deleting"{{else}}null{{end}},"annotations":{"item6.source-commit":{{printf "%q" (index .metadata.annotations "item6.source-commit")}},"item6.source-tree":{{printf "%q" (index .metadata.annotations "item6.source-tree")}},"item6.source-archive-sha256":{{printf "%q" (index .metadata.annotations "item6.source-archive-sha256")}},"item6.render-sha256":{{printf "%q" (index .metadata.annotations "item6.render-sha256")}},"item6.catalog-sha256":{{printf "%q" (index .metadata.annotations "item6.catalog-sha256")}},"item6.override-active":{{printf "%q" (index .metadata.annotations "item6.override-active")}}}},"spec":{"containers":[{{range $i,$c := .spec.containers}}{{if $i}},{{end}}{"name":{{printf "%q" $c.name}},"image":{{printf "%q" $c.image}}}{{end}}],"initContainers":[{{range $i,$c := .spec.initContainers}}{{if $i}},{{end}}{}{{end}}],"ephemeralContainers":[{{range $i,$c := .spec.ephemeralContainers}}{{if $i}},{{end}}{}{{end}}],"volumes":[{{range $i,$v := .spec.volumes}}{{if $i}},{{end}}{"persistentVolumeClaim":{{if $v.persistentVolumeClaim}}{}{{else}}null{{end}}}{{end}}]},"status":{"phase":{{printf "%q" .status.phase}},"conditions":[{{range $i,$c := .status.conditions}}{{if $i}},{{end}}{"type":{{printf "%q" $c.type}},"status":{{printf "%q" $c.status}}}{{end}}],"containerStatuses":[{{range $i,$c := .status.containerStatuses}}{{if $i}},{{end}}{"name":{{printf "%q" $c.name}},"imageID":{{printf "%q" $c.imageID}},"ready":{{printf "%t" $c.ready}}}{{end}}]}}`;
export const CONFIG_METADATA_TEMPLATE = `{"current-context":{{printf "%q" (index . "current-context")}},"clusters":[{{range $i,$c := .clusters}}{{if $i}},{{end}}{"cluster":{"server":{{printf "%q" $c.cluster.server}},"insecure-skip-tls-verify":{{if index $c.cluster "insecure-skip-tls-verify"}}true{{else}}false{{end}},"proxy-url":{{if index $c.cluster "proxy-url"}}true{{else}}false{{end}}}}{{end}}],"users":[{{range $i,$u := .users}}{{if $i}},{{end}}{"user":{"exec":{{if $u.user.exec}}true{{else}}false{{end}},"auth-provider":{{if index $u.user "auth-provider"}}true{{else}}false{{end}}}}{{end}}]}`;
export function metadataCommands(a: AppAllocation): string[][] {
	const prefix = [
		"--kubeconfig",
		a.kubeconfig,
		"--context",
		"kind-selfhosted-dev",
		"--request-timeout=5s",
	];
	return [
		[
			...prefix,
			"config",
			"view",
			"--minify",
			"-o",
			"go-template",
			"--template",
			CONFIG_METADATA_TEMPLATE,
		],
		[...prefix, "get", "namespace", a.namespace.name, "-o", "json"],
		...(["pod", "service", "endpoints", "ingress"] as const).map((kind) => [
			...prefix,
			"--namespace",
			a.namespace.name,
			"get",
			kind,
			a[kind].name,
			"-o",
			kind === "pod" ? "go-template" : "json",
			...(kind === "pod" ? ["--template", POD_METADATA_TEMPLATE] : []),
		]),
	];
}
export function verifyNativeConfig(a: AppAllocation, config: ObjectData): void {
	requireThat(
		config["current-context"] === a.context &&
			config.clusters?.length === 1 &&
			config.clusters[0].cluster.server === "https://127.0.0.1:42121" &&
			!config.clusters[0].cluster["insecure-skip-tls-verify"] &&
			!config.clusters[0].cluster["proxy-url"] &&
			config.users?.length === 1 &&
			!config.users[0].user.exec &&
			!config.users[0].user["auth-provider"],
		"native context/API TLS/no credential plugin",
	);
}
export function verifyMetadata(
	a: AppAllocation,
	observations: ObjectData[],
): void {
	requireThat(observations.length === 6, "complete native observation set");
	const [config, namespace, pod, service, endpoints, ingress] = observations;
	verifyNativeConfig(a, config);
	for (const [object, expected] of [
		[namespace, a.namespace],
		[pod, a.pod],
		[service, a.service],
		[endpoints, a.endpoints],
		[ingress, a.ingress],
	] as const) {
		requireThat(
			object?.metadata?.uid === expected.uid &&
				object.metadata.name === expected.name &&
				!object.metadata.deletionTimestamp,
			"native UID/name/deletion",
		);
		if (object !== namespace)
			requireThat(
				object.metadata.namespace === a.namespace.name,
				"native namespace",
			);
	}
	requireThat(
		pod.status?.phase === "Running" &&
			pod.status.conditions?.some(
				(c: ObjectData) => c.type === "Ready" && c.status === "True",
			),
		"ready serving Pod",
	);
	requireThat(
		pod.spec?.containers?.length === a.pod.containers.length &&
			(pod.spec.initContainers ?? []).length === 0 &&
			(pod.spec.ephemeralContainers ?? []).length === 0 &&
			!(pod.spec.volumes ?? []).some(
				(v: ObjectData) => v.persistentVolumeClaim,
			),
		"exact stateless container/PVC inventory",
	);
	for (const c of a.pod.containers) {
		const spec = pod.spec.containers.find((v: ObjectData) => v.name === c.name);
		const status = pod.status.containerStatuses?.find(
			(v: ObjectData) => v.name === c.name,
		);
		requireThat(
			spec?.image === c.image &&
				status?.imageID === c.imageID &&
				status.ready === true,
			"served immutable image/raw imageID",
		);
	}
	const annotations = pod.metadata.annotations ?? {};
	requireThat(
		annotations["item6.source-commit"] === a.source.commit &&
			annotations["item6.source-tree"] === a.source.tree &&
			annotations["item6.source-archive-sha256"] === a.source.archiveSha256 &&
			annotations["item6.render-sha256"] === a.source.renderSha256 &&
			annotations["item6.catalog-sha256"] === a.source.catalogSha256 &&
			annotations["item6.override-active"] === "false",
		"Home source/render/catalog/image provenance binding",
	);
	requireThat(
		service.spec?.ports?.some((p: ObjectData) => p.port === a.service.port),
		"bound Service port",
	);
	const addresses = (endpoints.subsets ?? []).flatMap(
		(s: ObjectData) => s.addresses ?? [],
	);
	requireThat(
		addresses.length > 0 &&
			addresses.every((v: ObjectData) => v.targetRef?.uid === a.pod.uid) &&
			!(endpoints.subsets ?? []).some(
				(s: ObjectData) => s.notReadyAddresses?.length,
			),
		"ready route endpoints for exact Pod",
	);
	const rules = ingress.spec?.rules ?? [];
	requireThat(
		rules.length === 1 &&
			rules[0].host === new URL(ORIGIN).hostname &&
			rules[0].http?.paths?.length === 1 &&
			rules[0].http.paths[0].path === "/" &&
			rules[0].http.paths[0].backend?.service?.name === a.service.name &&
			rules[0].http.paths[0].backend.service.port.number === a.service.port &&
			ingress.spec.tls?.some((t: ObjectData) =>
				t.hosts?.includes(new URL(ORIGIN).hostname),
			),
		"TLS ingress origin/backend",
	);
}
function privateBytes(path: string): Buffer {
	requireThat(realpathSync(path) === path, "non-symlink input");
	let parent = dirname(path);
	while (parent !== "/") {
		const s = lstatSync(parent);
		requireThat(
			s.isDirectory() && !s.isSymbolicLink() && (s.mode & 0o022) === 0,
			"non-writable canonical ancestors",
		);
		parent = dirname(parent);
	}
	const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const before = fstatSync(fd);
		requireThat(
			before.isFile() &&
				before.uid === process.getuid?.() &&
				(before.mode & 0o777) === 0o600 &&
				before.size <= 1024 * 1024,
			"owner-only bounded input",
		);
		const bytes = readFileSync(fd);
		const after = lstatSync(path);
		requireThat(
			before.dev === after.dev &&
				before.ino === after.ino &&
				before.size === bytes.length &&
				before.mtimeMs === after.mtimeMs,
			"stable input custody",
		);
		return bytes;
	} finally {
		closeSync(fd);
	}
}
export function verifyLeaseMetadata(
	a: AppAllocation,
	lease: ObjectData,
	allocationSha256: string,
	now = Date.now(),
): void {
	requireThat(
		lease["icdex_allocation_sha256"] === allocationSha256,
		"Home active lease allocation SHA-256 binding",
	);
	requireThat(
		lease.schema_version === 2 &&
			lease.lease_id === a.lease.id &&
			lease.invocation_id === a.invocationId &&
			lease.kind === "browser" &&
			JSON.stringify(lease.lanes) === JSON.stringify([LANE]) &&
			lease.owner_pid === a.lease.ownerPid &&
			lease.owner_process_start === a.lease.ownerStart &&
			Date.parse(lease.deadline) >= Date.parse(a.expiresAt) &&
			Date.parse(lease.acquired_at) <= now,
		"active Home browser lease",
	);
}
export function kernelLockMatches(
	fdInfo: string,
	ownerPid: number,
	inode: number,
): boolean {
	return (
		Number.isSafeInteger(ownerPid) &&
		Number.isSafeInteger(inode) &&
		new RegExp(
			`lock:.*FLOCK\\s+ADVISORY\\s+WRITE\\s+${ownerPid}\\s+[^ ]+:${inode}\\s+0\\s+EOF`,
		).test(fdInfo)
	);
}
function verifyLease(a: AppAllocation, allocationSha256: string): void {
	const lease = JSON.parse(privateBytes(a.lease.activePath).toString("utf8"));
	verifyLeaseMetadata(a, lease, allocationSha256);
	requireThat(
		typeof lease.scope_unit === "string" &&
			/^selfhosted-k8s-[a-f0-9]{12}\.scope$/.test(lease.scope_unit) &&
			readFileSync("/proc/self/cgroup", "utf8")
				.split(/[\/\n]/)
				.includes(lease.scope_unit),
		"consumer membership in the actual Home lease scope",
	);
	const processStat = readFileSync(`/proc/${a.lease.ownerPid}/stat`, "utf8");
	requireThat(
		processStat.slice(processStat.lastIndexOf(")") + 2).split(" ")[19] ===
			a.lease.ownerStart,
		"lease process start",
	);
	const locks = [lease.host_lock, ...(lease.lane_locks ?? [])];
	requireThat(
		locks.length === 2 &&
			locks[0]?.path === join(PLATFORM, "state/host-heavy.v2.lock") &&
			locks.some(
				(l) => l.path === join(PLATFORM, `state/leases/.locks/${LANE}.lock`),
			),
		"canonical host/lane locks",
	);
	for (const lock of locks) {
		requireThat(Number.isInteger(lock.fd) && lock.fd >= 0, "owner lock fd");
		const info = statSync(`/proc/${a.lease.ownerPid}/fd/${lock.fd}`);
		const pathInfo = lstatSync(lock.path);
		const fdInfo = readFileSync(
			`/proc/${a.lease.ownerPid}/fdinfo/${lock.fd}`,
			"utf8",
		);
		requireThat(
			pathInfo.isFile() &&
				(pathInfo.mode & 0o777) === 0o600 &&
				!pathInfo.isSymbolicLink() &&
				info.dev === lock.device &&
				info.ino === lock.inode &&
				pathInfo.dev === info.dev &&
				pathInfo.ino === info.ino &&
				info.uid === process.getuid?.() &&
				kernelLockMatches(fdInfo, a.lease.ownerPid, lock.inode),
			"actual kernel flock ownership",
		);
	}
}
export function readAppAllocation(): AppAllocation {
	requireThat(process.platform === "linux", "Linux native lease observation");
	const bytes = privateBytes(ALLOCATION_PATH);
	const a = validateAllocation(JSON.parse(bytes.toString("utf8")));
	verifyLease(a, digest(bytes));
	requireThat(
		realpathSync(a.source.directory) === a.source.directory,
		"source directory",
	);
	const git = (args: string[], binary = false) => {
		const result = spawnSync(
			"/usr/bin/git",
			["-C", a.source.directory, ...args],
			{
				timeout: 10_000,
				maxBuffer: 256 * 1024 * 1024,
				env: {
					PATH: "/usr/bin:/bin",
					GIT_CONFIG_NOSYSTEM: "1",
					GIT_CONFIG_GLOBAL: "/dev/null",
					GIT_NO_REPLACE_OBJECTS: "1",
					GIT_OPTIONAL_LOCKS: "0",
				},
			},
		);
		requireThat(result.status === 0, "controlled source observation");
		return binary
			? digest(result.stdout)
			: result.stdout.toString("utf8").trim();
	};
	requireThat(
		git(["rev-parse", "HEAD"]) === a.source.commit &&
			git(["rev-parse", "HEAD^{tree}"]) === a.source.tree &&
			git(["status", "--porcelain", "--untracked-files=all"]) === "" &&
			git(["archive", "--format=tar", a.source.commit], true) ===
				a.source.archiveSha256,
		"exact clean source/archive",
	);
	const profile = lstatSync(a.profile.directory);
	requireThat(
		realpathSync(a.profile.directory) === a.profile.directory &&
			profile.isDirectory() &&
			profile.uid === a.profile.uid &&
			(profile.mode & 0o777) === 0o700 &&
			profile.dev === a.profile.device &&
			profile.ino === a.profile.inode,
		"current synthetic profile custody",
	);
	for (const directory of [
		a.artifacts.directory,
		a.artifacts.temporaryDirectory,
	]) {
		const st = lstatSync(directory);
		requireThat(
			realpathSync(directory) === directory &&
				st.isDirectory() &&
				st.uid === a.artifacts.uid &&
				(st.mode & 0o777) === 0o700,
			"private artifact/temp custody",
		);
		if (directory === a.artifacts.directory)
			requireThat(
				st.dev === a.artifacts.device && st.ino === a.artifacts.inode,
				"artifact directory identity",
			);
	}
	for (const [path, expected] of [
		[a.kubectl.path, a.kubectl.sha256],
		[a.browser.executablePath, a.browser.executableSha256],
		[a.browser.trustedCaFile, a.browser.trustedCaSha256],
	])
		requireThat(
			realpathSync(path) === path && digest(readFileSync(path)) === expected,
			"pinned native tool/browser/trusted CA",
		);
	requireThat(
		realpathSync(a.kubeconfig) === a.kubeconfig,
		"canonical kubeconfig",
	);
	const kubeFd = openSync(
		a.kubeconfig,
		constants.O_RDONLY | constants.O_NOFOLLOW,
	);
	try {
		const st = fstatSync(kubeFd);
		requireThat(
			st.isFile() &&
				st.uid === process.getuid?.() &&
				(st.mode & 0o777) === 0o600,
			"owner-only kubeconfig custody",
		);
	} finally {
		closeSync(kubeFd);
	}
	const observations = metadataCommands(a).map((args, index) => {
		const result = spawnSync(a.kubectl.path, args, {
			encoding: "utf8",
			timeout: 8_000,
			maxBuffer: 4 * 1024 * 1024,
			env: { PATH: "/usr/bin:/bin", HOME, LANG: "C.UTF-8" },
		});
		requireThat(result.status === 0, "read-only native metadata query");
		const observation = JSON.parse(result.stdout);
		if (index === 0) verifyNativeConfig(a, observation);
		return observation;
	});
	verifyMetadata(a, observations);
	verifyLease(a, digest(bytes));
	requireThat(
		digest(privateBytes(ALLOCATION_PATH)) === digest(bytes),
		"unchanged allocation during observation",
	);
	validateAllocation(a);
	return a;
}
