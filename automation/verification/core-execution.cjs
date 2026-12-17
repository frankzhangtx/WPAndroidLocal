"use strict";

const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const {createHash, randomUUID} = require("node:crypto");
const {coreExecution, packageFilter} = require("./contract-protocol.cjs");
const {validateContract} = require("./contract.cjs");
const {validateCollection} = require("./inventory.cjs");
const {gradleArguments} = require("./bounded-execution.cjs");
const {sameCandidate} = require("./verification-reuse.cjs");
const hash = value => createHash("sha256").update(value).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const assert = (ok, message) => { if (!ok) throw new Error(message); };
function atomic(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", {flag: "wx", mode: 0o600});
  fs.renameSync(temporary, file);
}
function git(root, args) {
  return cp.execFileSync("git", ["-C", root, ...args], {maxBuffer: 128 * 1024 * 1024});
}
function binding(contractFile, configFile, root, mapping) {
  // Track every repository input, including new test sources. Ignored build
  // outputs are deliberately excluded, just as they are from the task diff.
  const files = [...new Set(git(root, ["ls-files", "-co", "--exclude-standard", "-z"]).toString().split("\0").filter(Boolean))].sort();
  const contents = files.map(file => {
    const absolute = path.join(root, file);
    if (!fs.existsSync(absolute)) return [file, null];
    const stat = fs.lstatSync(absolute);
    return [file, stat.mode, stat.isSymbolicLink() ? fs.readlinkSync(absolute) : stat.isFile() ? hash(fs.readFileSync(absolute)) : null];
  });
  return {head: git(root, ["rev-parse", "HEAD"]).toString().trim(), sourceSha256: hash(JSON.stringify(contents)),
    environmentSha256: require("./project.cjs").buildEnvironmentBinding(require("./project.cjs").gradleBuildRoot(read(configFile), root)),
    contractSha256: hash(fs.readFileSync(contractFile)), configSha256: hash(fs.readFileSync(configFile)), mappingSha256: hash(JSON.stringify(mapping))};
}
function inputDigest(files) {
  const digest = createHash("sha256");
  function visit(file, ancestors) {
    digest.update(JSON.stringify(file));
    if (!fs.existsSync(file)) { digest.update("missing"); return; }
    const real = fs.realpathSync(file);
    const stat = fs.statSync(real);
    if (stat.isDirectory()) {
      assert(!ancestors.includes(real), "Cycle in declared Gradle input");
      for (const child of fs.readdirSync(real).sort()) visit(path.join(file, child), [...ancestors, real]);
    } else {
      assert(stat.isFile(), "Unsupported Gradle input type");
      digest.update(hash(fs.readFileSync(real)));
    }
  }
  for (const file of files) visit(file, []);
  return digest.digest("hex");
}
function inputsMatch(record) {
  return Array.isArray(record.inputPaths) && record.inputPaths.length > 0 &&
    inputDigest(record.inputPaths) === record.inputSha256;
}
function inEnvelope(target, test) {
  if (target.gradleTask !== test.taskPath) return false;
  if (packageFilter(target.filter)) return test.className.startsWith(target.filter.slice(0, -1));
  return target.filter === test.className || target.filter === `${test.className}.${test.name}` || target.filter === `${test.className}#${test.name}`;
}
function validateMapping(contract, mapping) {
  assert(mapping?.version === 1 && Array.isArray(mapping.criteria) && mapping.criteria.length === contract.acceptanceCriteria.length,
    "Map every approved core criterion to actual tests");
  const criteria = new Set();
  const claimedTests = new Set();
  for (const item of mapping.criteria) {
    assert(Number.isInteger(item.criterion) && !criteria.has(item.criterion) &&
      item.expected === contract.acceptanceCriteria[item.criterion - 1] && Array.isArray(item.tests) && item.tests.length > 0,
    "Core mapping changed an expected result or omitted its tests");
    criteria.add(item.criterion);
    for (const approved of contract.verification?.cases ?? []) {
      if (approved.criterion !== item.criterion) continue;
      const taskPath = contract.targetTests[approved.test.target].gradleTask;
      assert(item.tests.some(test => test.taskPath === taskPath && test.className === approved.test.className &&
        test.name === approved.test.name), `Core mapping omitted approved behavior: ${approved.id}`);
    }
    for (const test of item.tests) {
      const identity = JSON.stringify([test.taskPath, test.className, test.name]);
      assert(!claimedTests.has(identity), "Core criteria require distinct test evidence");
      claimedTests.add(identity);
    }
    for (const test of item.tests) assert(typeof test.className === "string" && /^[A-Za-z_$][A-Za-z0-9_.$]*$/.test(test.className) &&
      typeof test.name === "string" && test.name.trim() && contract.targetTests.some(target => inEnvelope(target, test)),
    "Mapped core test exceeds the approved test envelope");
  }
  assert(contract.acceptanceCriteria.every((_, index) => criteria.has(index + 1)), "Core criterion is missing");
  return mapping;
}
function evaluate(contract, mapping, collection) {
  validateMapping(contract, mapping);
  return mapping.criteria.map(item => ({criterion: item.criterion, expected: item.expected,
    tests: item.tests.map(test => {
      const found = collection.cases.filter(actual => actual.taskPath === test.taskPath && actual.className === test.className && actual.name === test.name);
      assert(found.length === 1 && found[0].result === "SUCCESS", `Core test missing, failed or skipped: ${test.className}.${test.name}`);
      return {...test, result: "SUCCESS"};
    }), result: "PASSED"}));
}
function assertTestIntegrity(config, root, baseline, head) {
  const {matchesPath} = require("./contract.cjs");
  const testPaths = (config.androidProject.testPaths ?? []);
  const args = head ? ["diff", "--no-renames", "--unified=0", baseline, head, "--", ...testPaths] :
    ["diff", "--no-renames", "--unified=0", baseline, "--", ...testPaths];
  const diff = git(root, args).toString();
  const added = diff.split("\n").filter(line => line.startsWith("+") && !line.startsWith("+++"));
  const removed = diff.split("\n").filter(line => line.startsWith("-") && !line.startsWith("---"));
  if (!head) {
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).toString().split("\0").filter(Boolean);
    for (const file of untracked.filter(file => testPaths.some(pattern => matchesPath(pattern, file)) && /\.(?:java|kt|groovy)$/.test(file)))
      added.push(fs.readFileSync(path.join(root, file), "utf8"));
  }
  const assertions = lines => lines.reduce((total, line) => total + (line.match(/\b(?:assert[A-Z]\w*|assert|expect|fail)\s*\(/g) ?? []).length, 0);
  assert(assertions(added) >= assertions(removed), "Core changes removed assertions without preserving them in the candidate");
  const weak = /assertTrue\(true\)|assertFalse\(false\)/;
  assert(!added.some(line => weak.test(line)), "Core changes introduced skipped or weakened tests");
  if (!head) {
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).toString().split("\0").filter(Boolean);
    for (const file of untracked.filter(file => testPaths.some(pattern => matchesPath(pattern, file)) && /\.(?:java|kt|groovy)$/.test(file)))
      assert(!weak.test(fs.readFileSync(path.join(root, file), "utf8")), `Skipped or weakened new core test: ${file}`);
  }
}
function load(contractFile, configFile) {
  const contract = read(contractFile), config = read(configFile);
  validateContract(contract, config);
  assert(coreExecution(contract), "Core execution requires an approved core contract");
  return {contract, config};
}
function remaining(evidence, contract) {
  const queue = read(path.join(path.dirname(path.dirname(evidence)), "inbox/queue.json"));
  const item = queue.items.find(item => item.taskId === contract.id);
  const deadline = item?.executionDeadline ?? Date.parse(queue.active?.createdAt) + contract.execution.maxRunMs;
  assert(Number.isFinite(deadline) && deadline > Date.now(), "Original task execution budget exhausted");
  return Math.max(1, Math.min(contract.execution.maxStageMs, deadline - Date.now()));
}
function executeTests(contract, config, root, directory, targets, timeout) {
  fs.mkdirSync(directory, {recursive: true});
  const request = {runId: randomUUID(), phase: "core", targets, output: path.join(directory, "events.jsonl")};
  const requestFile = path.join(directory, "request.json");
  atomic(requestFile, request);
  const buildRoot = require("./project.cjs").gradleBuildRoot(config, root);
  const tasks = [...new Set(targets.map(target => target.gradleTask))];
  const args = [...tasks, ...gradleArguments(contract, tasks, config, root, "focused"), "--console=plain",
    "--init-script", path.join(__dirname, "runtime.init.gradle"),
    "--init-script", path.join(__dirname, "collect.init.gradle"), `-Dorchestrator.inventoryRequest=${requestFile}`,
    "--init-script", path.join(__dirname, "core-compile.init.gradle"), `-Dorchestrator.coreCompile=${path.join(directory, "compile.jsonl")}`];
  if (contract.schemaVersion >= 10 && process.env.AUTOMATION_WORKER_TOKEN) {
    const bridge = process.env.OPENCODE_ANDROID_ORCHESTRATOR_QUEUE_CLI;
    assert(bridge, "Missing supervised profile bridge");
    cp.execFileSync(process.execPath, [bridge, "_profile-recheck", root], {cwd: root, timeout: 60000, stdio: "pipe"});
  }
  const fd = fs.openSync(path.join(directory, "gradle.log"), "wx", 0o600);
  let result;
  try { result = cp.spawnSync(path.join(buildRoot, "gradlew"), args, {cwd: buildRoot, stdio: ["ignore", fd, fd], timeout}); }
  finally { fs.closeSync(fd); }
  atomic(path.join(directory, "process.json"), {args, cwd: buildRoot, status: result.status, signal: result.signal, error: result.error?.message ?? null});
  assert(!result.error && !result.signal, "Core build did not finish within its execution budget");
  const events = fs.existsSync(request.output) ? fs.readFileSync(request.output, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  // A non-core assertion can make Gradle fail after a complete event stream.
  // It is retained as feedback, then the core tests are executed separately.
  const completed = result.status === 0 || events.at(-1)?.kind === "end" && events.some(event => event.kind === "case" && event.result === "FAILURE");
  const log = fs.readFileSync(path.join(directory, "gradle.log"), "utf8");
  const summary = (log.match(/\* What went wrong:([\s\S]*?)(?:\* Try:|$)/)?.[1] ?? log.slice(-3000)).trim();
  assert(completed, `Compilation or test discovery failed (${result.status}): ${summary}\nLog: ${path.join(directory, "gradle.log")}`);
  const normalized = events.map(event => event.kind === "end" || event.kind === "taskEnd" ? {...event, failure: null} : event);
  const collection = validateCollection(normalized, request, 0);
  const compilations = fs.readFileSync(path.join(directory, "compile.jsonl"), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
  const modules = config.androidProject.capabilities.modules;
  const compileResults = tasks.map(task => {
    const module = modules.find(module => module.tasks.some(value => value.path === task));
    const selected = module?.tasks.find(value => value.path === task);
    const localTask = selected?.localPath ?? task;
    const prefix = localTask.slice(0, localTask.lastIndexOf(":"));
    const variant = selected?.variant ?? "";
    const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:compile${variant}(?:Java(?:WithJavac)?|Kotlin|Groovy)$`, "i");
    const actual = compilations.filter(value => pattern.test(value.task) && value.root === path.resolve(root, module?.buildId && config.androidProject.capabilities.version === 2
      ? config.androidProject.capabilities.builds.find(build => build.id === module.buildId).root : config.androidProject.capabilities.buildRoot));
    assert(actual.some(value => value.failure === null && (!value.skipped || value.upToDate || value.fromCache || value.noSource)),
      `No successful product compilation recorded for ${task} (${variant})`);
    return {task, module: module.gradlePath, variant, result: "PASSED", compilationTasks: actual};
  });
  const runtime = require("./project.cjs").parseBuildRuntime(log);
  const inputs = compilations.filter(value => value.inputPaths);
  assert(inputs.length > 0, "No declared Gradle test inputs recorded");
  return {...collection, compileResults, runtime, inputPaths: inputs.flatMap(value => value.inputPaths), processExitCode: result.status};
}
function evidenceFiles(directory) {
  return fs.readdirSync(directory, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry =>
    entry.isDirectory() ? evidenceFiles(path.join(directory, entry.name)).map(([file, digest]) => [`${entry.name}/${file}`, digest]) :
      [[entry.name, hash(fs.readFileSync(path.join(directory, entry.name)))]]);
}
function verify(contractFile, configFile, root, evidence, phase = "green", mappingJson) {
  const {contract, config} = load(contractFile, configFile);
  const output = path.join(evidence, phase === "integration" ? "core-integration.json" : "core-verification.json");
  const old = fs.existsSync(output) ? read(output) : null;
  atomic(output, {valid: false, state: "RUNNING", startedAt: new Date().toISOString(),
    criteria: contract.acceptanceCriteria.map((expected, index) => ({criterion: index + 1, expected, result: "NOT_RUN"})), compileResults: []});
  try {
    const mappingFile = path.join(evidence, "core-test-mapping.json");
    if (mappingJson?.startsWith("--mapping=")) {
      const relative = mappingJson.slice("--mapping=".length);
      const {matchesPath} = require("./contract.cjs");
      assert(contract.allowedPaths.some(pattern => matchesPath(pattern, relative)) &&
        !contract.forbiddenPaths.some(pattern => matchesPath(pattern, relative)), "Mapping file is outside the approved change scope");
      const file = fs.realpathSync(path.resolve(root, relative));
      assert(file.startsWith(fs.realpathSync(root) + path.sep), "Mapping file escapes the task root");
      mappingJson = fs.readFileSync(file, "utf8");
    }
    let mapping;
    try { mapping = validateMapping(contract, mappingJson ? JSON.parse(mappingJson) : read(mappingFile)); }
    catch (error) { atomic(output, {valid: false, diagnostic: error.message}); throw error; }
    atomic(mappingFile, mapping);
    const origin = read(path.join(evidence, "origin.json"));
    assertTestIntegrity(config, root, origin.baselineHead, phase === "integration" ? "HEAD" : null);
    const before = binding(contractFile, configFile, root, mapping);
    if (old?.valid && inputsMatch(old) && sameCandidate(old.binding, before) && old.runtimeEnvironmentSha256 ===
      require("./project.cjs").buildEnvironmentBinding(require("./project.cjs").gradleBuildRoot(config, root), old.runtime)) {
      checkFiles(old, evidence);
      atomic(output, old);
      return old;
    }
    const directory = path.join(evidence, "core-attempts", randomUUID());
    fs.mkdirSync(directory, {recursive: true});
    const record = {version: 1, valid: false, phase, binding: before, startedAt: new Date().toISOString(), attemptPath: path.relative(evidence, directory),
      criteria: mapping.criteria.map(item => ({...item, result: "NOT_RUN"})), compileResults: []};
    atomic(output, record);
    try {
      let collection = executeTests(contract, config, root, path.join(directory, "selected"), contract.targetTests, remaining(evidence, contract));
      const selectedInputs = collection.inputPaths;
      record.extraFailures = collection.cases.filter(test => test.result !== "SUCCESS" &&
        !mapping.criteria.some(item => item.tests.some(core => core.taskPath === test.taskPath && core.className === test.className && core.name === test.name)));
      if (record.extraFailures.some(test => test.result === "FAILURE")) {
        const targets = [...new Map(mapping.criteria.flatMap(item => item.tests.map(test => ({gradleTask: test.taskPath, filter: `${test.className}.${test.name}`}))).map(test => [JSON.stringify(test), test])).values()];
        collection = executeTests(contract, config, root, path.join(directory, "core-only"), targets, remaining(evidence, contract));
      }
      record.criteria = mapping.criteria.map(item => ({criterion: item.criterion, expected: item.expected,
        tests: item.tests.map(test => ({...test, result: collection.cases.find(actual => actual.taskPath === test.taskPath &&
          actual.className === test.className && actual.name === test.name)?.result ?? "NOT_RUN"}))}));
      record.criteria = evaluate(contract, mapping, collection);
      assert(collection.processExitCode === 0, "Core-only execution did not pass");
      record.compileResults = collection.compileResults;
      record.runtime = collection.runtime;
      record.runtimeEnvironmentSha256 = require("./project.cjs").buildEnvironmentBinding(
        require("./project.cjs").gradleBuildRoot(config, root), collection.runtime);
      assert(sameCandidate(before, binding(contractFile, configFile, root, mapping)), "Candidate changed during verification");
      record.inputPaths = [...new Set([...selectedInputs, ...collection.inputPaths])].sort();
      record.inputSha256 = inputDigest(record.inputPaths);
      record.valid = true;
    } catch (error) { record.diagnostic = error.message; }
    record.finishedAt = new Date().toISOString();
    record.files = ["selected", "core-only"].filter(name => fs.existsSync(path.join(directory, name))).flatMap(name => evidenceFiles(path.join(directory, name)).map(([file, digest]) => [`${name}/${file}`, digest]));
    atomic(path.join(directory, "result.json"), record);
    atomic(output, record);
    assert(record.valid, record.diagnostic);
    return record;
  } catch (error) {
    const failed = read(output);
    if (!failed.diagnostic) atomic(output, {...failed, valid: false, diagnostic: error.message,
      criteria: failed.criteria ?? contract.acceptanceCriteria.map((expected, index) => ({criterion: index + 1, expected, result: "NOT_RUN"})),
      finishedAt: new Date().toISOString()});
    throw error;
  }
}
function checkFiles(record, evidence) {
  assert(Array.isArray(record.files) && record.files.length > 0, "Core execution evidence is missing");
  for (const [file, digest] of record.files) assert(hash(fs.readFileSync(path.join(evidence, record.attemptPath, file))) === digest, "Core execution evidence changed");
  const sealed = read(path.join(evidence, record.attemptPath, "result.json"));
  assert(JSON.stringify(sealed) === JSON.stringify(record), "Core evaluation record changed");
}
function check(contractFile, configFile, root, evidence, phase = "green") {
  const {contract, config} = load(contractFile, configFile);
  const mapping = validateMapping(contract, read(path.join(evidence, "core-test-mapping.json")));
  const record = read(path.join(evidence, phase === "integration" ? "core-integration.json" : "core-verification.json"));
  assert(record.valid, "Core verification is absent or stale for this candidate");
  assert(inputsMatch(record), "Core verification is absent or stale: declared Gradle test inputs changed");
  const current = binding(contractFile, configFile, root, mapping);
  assert(sameCandidate(record.binding, current), "Core verification is absent or stale: " +
    Object.keys(current).filter(key => current[key] !== record.binding[key]).join(", "));
  checkFiles(record, evidence);
  assert(record.runtimeEnvironmentSha256 === require("./project.cjs").buildEnvironmentBinding(
    require("./project.cjs").gradleBuildRoot(config, root), record.runtime), "Core build or test JVM inputs changed");
  assert(record.criteria.length === contract.acceptanceCriteria.length && record.criteria.every(item => item.result === "PASSED") &&
    record.compileResults.length > 0 && record.compileResults.every(item => item.result === "PASSED"), "Core verification is incomplete");
  return record;
}

function repair(contractFile, configFile, root, evidence) {
  const {contract} = load(contractFile, configFile);
  const mappingFile = path.join(evidence, "core-test-mapping.json");
  const current = binding(contractFile, configFile, root, fs.existsSync(mappingFile) ? read(mappingFile) : null);
  const verificationFile = path.join(evidence, "core-verification.json");
  const diagnostic = fs.existsSync(verificationFile) ? read(verificationFile).diagnostic ?? "Coder exited before delivery" : "Coder exited before verification";
  const file = path.join(evidence, "core-repair.json");
  const ledger = fs.existsSync(file) ? read(file) : {version: 1, attempts: []};
  const stableDiagnostic = String(diagnostic).replace(/core-attempts\/[a-f0-9-]+\//g, "core-attempts/<attempt>/");
  const fingerprint = hash(JSON.stringify([current, stableDiagnostic]));
  const previous = ledger.attempts.at(-1);
  const repeated = previous?.fingerprint === fingerprint ? previous.repeated + 1 : 1;
  const budget = remaining(evidence, contract);
  ledger.attempts.push({at: new Date().toISOString(), fingerprint, diagnostic, binding: current, repeated, remainingStageMs: budget,
    nextAction: repeated >= 2 ? "Change diagnosis or repair strategy before retrying" : "Repair the compilation or core test failure"});
  atomic(file, ledger);
  assert(repeated < 3, "No progress after repeated identical inputs and diagnostics; preserve patch and inspect core-repair.json");
  return ledger;
}

module.exports = {assertTestIntegrity, validateMapping, evaluate, binding, verify, check, inEnvelope};
if (require.main === module) {
  (async () => {
    const [action, contractFile, configFile, root, evidence, phase, mappingJson] = process.argv.slice(2);
    let release;
    try {
      if (action !== "check") {
        const bridge = process.env.OPENCODE_ANDROID_ORCHESTRATOR_QUEUE_CLI;
        assert(bridge && path.isAbsolute(bridge), "Trusted queue bridge is missing");
        const {pathToFileURL} = require("node:url");
        const storage = await import(pathToFileURL(path.join(path.dirname(bridge), "storage.js")).href);
        const lock = path.join(evidence, "core-execution.lock");
        if (fs.existsSync(lock)) storage.recoverLock(lock);
        release = storage.fileLock(lock);
      }
      const result = action === "repair" ? repair(contractFile, configFile, root, evidence) :
        action === "check" ? check(contractFile, configFile, root, evidence, phase) :
          verify(contractFile, configFile, root, evidence, phase, mappingJson);
      process.stdout.write(JSON.stringify(result) + "\n");
    } finally { release?.(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
