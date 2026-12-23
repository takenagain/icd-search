import assert from "node:assert/strict";
import test from "node:test";
import { hostname, userInfo } from "node:os";
import { join } from "node:path";
import {
	validateAllocation,
	metadataCommands,
	kernelLockMatches,
	POD_METADATA_TEMPLATE,
	CONFIG_METADATA_TEMPLATE,
	verifyMetadata,
	verifyNativeConfig,
	verifyLeaseMetadata,
	type AppAllocation,
} from "./native-runtime-admission.ts";
const home = userInfo().homedir;
const sha = "a".repeat(64);
function allocation(): AppAllocation {
	return {
		schema: 1,
		app: "icdex",
		invocationId: "test-invocation",
		invocationHost: hostname(),
		expiresAt: new Date(Date.now() + 600_000).toISOString(),
		source: {
			directory: "/synthetic/source",
			commit: "a".repeat(40),
			tree: "b".repeat(40),
			archiveSha256: sha,
			catalogSha256: sha,
			renderSha256: sha,
		},
		namespace: { name: "icdex-ui", uid: "namespace-uid" },
		pod: {
			name: "home-bound-pod",
			uid: "pod-uid",
			containers: [
				{
					name: "app",
					image: "local/app@sha256:" + sha,
					imageID: "containerd://sha256:" + sha,
				},
			],
		},
		service: { name: "home-bound-service", uid: "service-uid", port: 8080 },
		endpoints: { name: "home-bound-service", uid: "endpoints-uid" },
		ingress: { name: "home-bound-route", uid: "route-uid" },
		origin: "https://icdex-ui.localhost:18443",
		overrideActive: false,
		pvcs: [],
		kubectl: { path: "/synthetic/kubectl", sha256: sha },
		kubeconfig: join(home, ".local/share/selfhosted-k8s/kubeconfig"),
		context: "kind-selfhosted-dev",
		lease: {
			id: "lease-id",
			ownerPid: 1234,
			ownerStart: "999",
			activePath: join(
				home,
				".local/share/selfhosted-k8s/state/host-heavy.json",
			),
		},
		profile: {
			directory: join(home, ".local/share/icd-search/ui-profiles/synthetic"),
			uid: process.getuid!(),
			device: 1,
			inode: 2,
			exclusiveInvocationId: "test-invocation",
		},
		artifacts: {
			directory: join(home, ".local/share/icd-search/ui-runs/test-invocation"),
			temporaryDirectory: join(
				home,
				".local/share/icd-search/ui-runs/test-invocation/tmp",
			),
			uid: process.getuid!(),
			device: 1,
			inode: 3,
		},
		browser: {
			executablePath: "/synthetic/chrome",
			executableSha256: sha,
			version: "approved-version",
			trustedCaFile: "/synthetic/ca",
			trustedCaSha256: sha,
			tlsVerification: "normal",
		},
		lifecycle: {
			id: "restart-allocation",
			phase: "baseline",
			previousPodUid: null,
			profileDevice: 1,
			profileInode: 2,
		},
	};
}
function observations(a: AppAllocation): any[] {
	const metadata = (v: any) => ({
		name: v.name,
		uid: v.uid,
		namespace: a.namespace.name,
	});
	const annotations = Object.fromEntries(
		Object.entries({
			"source-commit": a.source.commit,
			"source-tree": a.source.tree,
			"source-archive-sha256": sha,
			"render-sha256": sha,
			"catalog-sha256": sha,
			"override-active": "false",
		}).map(([k, v]) => ["item6." + k, v]),
	);
	return [
		{
			"current-context": a.context,
			clusters: [{ cluster: { server: "https://127.0.0.1:42121" } }],
			users: [{ user: {} }],
		},
		{ metadata: metadata(a.namespace) },
		{
			metadata: { ...metadata(a.pod), annotations },
			spec: {
				containers: a.pod.containers.map((c) => ({
					name: c.name,
					image: c.image,
				})),
			},
			status: {
				phase: "Running",
				conditions: [{ type: "Ready", status: "True" }],
				containerStatuses: a.pod.containers.map((c) => ({ ...c, ready: true })),
			},
		},
		{ metadata: metadata(a.service), spec: { ports: [{ port: 8080 }] } },
		{
			metadata: metadata(a.endpoints),
			subsets: [{ addresses: [{ targetRef: { uid: a.pod.uid } }] }],
		},
		{
			metadata: metadata(a.ingress),
			spec: {
				rules: [
					{
						host: new URL(a.origin).hostname,
						http: {
							paths: [
								{
									path: "/",
									backend: {
										service: { name: a.service.name, port: { number: 8080 } },
									},
								},
							],
						},
					},
				],
				tls: [{ hosts: [new URL(a.origin).hostname] }],
			},
		},
	];
}
test("finite owner inputs and read-only explicit commands", () => {
	const a = validateAllocation(allocation());
	const commands = metadataCommands(a);
	assert.equal(commands.length, 6);
	for (const args of commands) {
		assert.deepEqual(args.slice(0, 6), [
			"--kubeconfig",
			a.kubeconfig,
			"--context",
			"kind-selfhosted-dev",
			"--request-timeout=5s",
			args[5],
		]);
		assert(
			!args.some((v) =>
				/^(apply|delete|patch|exec|logs|secrets|--insecure-skip-tls-verify)$/.test(
					v,
				),
			),
		);
	}
	verifyMetadata(a, observations(a));
});
test("missing, wrong context, owner, profile and lifecycle inputs fail", () => {
	assert.throws(() => validateAllocation({}));
	for (const change of [
		(a: any) => (a.context = "production"),
		(a: any) => (a.kubeconfig = "/tmp/kubeconfig"),
		(a: any) => (a.expiresAt = new Date(0).toISOString()),
		(a: any) => (a.profile.exclusiveInvocationId = "other"),
		(a: any) => (a.profile.uid = -1),
		(a: any) => (a.lifecycle.profileInode = 5),
		(a: any) => (a.lifecycle.phase = "restart-verified"),
		(a: any) => (a.pvcs = ["unexpected"]),
		(a: any) => (a.browser.tlsVerification = "disabled"),
		(a: any) => delete a.namespace,
	]) {
		const a = allocation();
		change(a);
		assert.throws(() => validateAllocation(a));
	}
});
test("native UID, image, route, PVC, readiness and provenance mismatches refuse", () => {
	for (const change of [
		(o: any[]) => (o[1].metadata.uid = "other"),
		(o: any[]) => (o[2].status.containerStatuses[0].imageID = "other"),
		(o: any[]) =>
			(o[2].spec.volumes = [
				{ persistentVolumeClaim: { claimName: "owner-data" } },
			]),
		(o: any[]) => (o[2].status.phase = "Pending"),
		(o: any[]) => delete o[2].metadata.annotations["item6.render-sha256"],
		(o: any[]) => (o[4].subsets[0].addresses[0].targetRef.uid = "other"),
		(o: any[]) => (o[5].spec.rules[0].host = "owner.localhost"),
		(o: any[]) =>
			(o[5].spec.rules[0].http.paths[0].backend.service.name = "other"),
	]) {
		const a = allocation();
		const o = observations(a);
		change(o);
		assert.throws(() => verifyMetadata(a, o));
	}
});
test("TLS and credential-plugin checks precede native resource queries", () => {
	const a = allocation();
	for (const change of [
		(c: any) => (c.clusters[0].cluster["insecure-skip-tls-verify"] = true),
		(c: any) => (c.users[0].user.exec = { command: "untrusted" }),
		(c: any) => (c["current-context"] = "wrong"),
	]) {
		const c = observations(a)[0];
		change(c);
		assert.throws(() => verifyNativeConfig(a, c));
	}
});
test("active Home lease must bind exact allocation bytes, invocation and deadline", () => {
	const a = allocation();
	const lease = {
		schema_version: 2,
		lease_id: a.lease.id,
		invocation_id: a.invocationId,
		kind: "browser",
		lanes: ["icdex-ui"],
		owner_pid: a.lease.ownerPid,
		owner_process_start: a.lease.ownerStart,
		deadline: a.expiresAt,
		acquired_at: new Date(Date.now() - 1000).toISOString(),
		icdex_allocation_sha256: sha,
	};
	verifyLeaseMetadata(a, lease, sha);
	for (const change of [
		(v: any) => (v.icdex_allocation_sha256 = "other"),
		(v: any) => (v.owner_process_start = "changed"),
		(v: any) => (v.invocation_id = "other"),
		(v: any) => (v.lanes = ["manual"]),
		(v: any) => (v.deadline = new Date(0).toISOString()),
	]) {
		const v = structuredClone(lease);
		change(v);
		assert.throws(() => verifyLeaseMetadata(a, v, sha));
	}
});

test("kernel witness requires the exact write-flock holder and inode", () => {
	const witness = "lock: 1: FLOCK ADVISORY WRITE 1234 00:25:42 0 EOF";
	assert.equal(kernelLockMatches(witness, 1234, 42), true);
	assert.equal(kernelLockMatches(witness, 1235, 42), false);
	assert.equal(kernelLockMatches(witness, 1234, 43), false);
	assert.equal(
		kernelLockMatches(witness.replace("WRITE", "READ"), 1234, 42),
		false,
	);
	assert.equal(kernelLockMatches("pos: 0", 1234, 42), false);
});

test("native projections exclude environment and credential data", () => {
	assert(!POD_METADATA_TEMPLATE.includes(".env"));
	assert(!CONFIG_METADATA_TEMPLATE.includes("token"));
	assert(!CONFIG_METADATA_TEMPLATE.includes("client-key"));
	const commands = metadataCommands(allocation());
	const pod = commands.find((args) => args.includes("pod"))!;
	assert(pod.includes(POD_METADATA_TEMPLATE));
	assert(commands[0].includes(CONFIG_METADATA_TEMPLATE));
});
