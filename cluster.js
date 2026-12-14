// Multi-core: ek machine par kai workers (WEB_CONCURRENCY). Chalane ke liye: npm run start:cluster
const cluster = /** @type {import("cluster").Cluster} */ (/** @type {unknown} */ (require("cluster")));
const os = require("os");
const n = Math.max(1, parseInt(process.env.WEB_CONCURRENCY, 10) || os.cpus().length);

if (cluster.isPrimary) {
    console.log(`Primary ${process.pid}: starting ${n} workers`);
    for (let i = 0; i < n; i++) cluster.fork();
    cluster.on("exit", (w, code) => {
        console.log(`Worker ${w.process.pid} exited (${code}); respawning`);
        setTimeout(() => cluster.fork(), 1000);
    });
    for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { for (const id in cluster.workers) cluster.workers[id].kill(sig); process.exit(0); });
} else {
    require("./app").start();
}