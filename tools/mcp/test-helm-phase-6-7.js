#!/usr/bin/env node

/**
 * Test suite for Helm Phase 6 & 7
 * Tests budget management, forecasting, and quality metrics
 */

import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function runTest(name, message) {
  return new Promise((resolve) => {
    console.log(`\n${"=".repeat(70)}`);
    console.log(`TEST: ${name}`);
    console.log(`${"=".repeat(70)}`);

    const server = spawn("node", [path.join(__dirname, "helm-server.js")], {
      cwd: path.resolve(__dirname, "../../"),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let output = "";
    let errorOutput = "";

    server.stdout.on("data", (data) => {
      const line = data.toString().trim();
      if (line) {
        output = line;
      }
    });

    server.stderr.on("data", (data) => {
      errorOutput += data.toString();
    });

    setTimeout(() => {
      console.log("[Request]:", JSON.stringify(message, null, 2));
      server.stdin.write(JSON.stringify(message) + "\n");

      setTimeout(() => {
        let passed = false;
        if (output) {
          try {
            const parsed = JSON.parse(output);
            const result = parsed.result?.text ? JSON.parse(parsed.result.text) : parsed.result;
            console.log("[Response]:", JSON.stringify(result, null, 2));
            passed = !parsed.error && Boolean(result) && typeof result === "object" && Object.keys(result).length > 0;
            console.log(`[Status]: ${passed ? "✅ PASS" : "❌ FAIL"}`);
          } catch (e) {
            console.log("[Response]:", output);
            console.log("[Status]: ❌ FAIL (parse error)");
          }
        } else {
          console.log("[Status]: ❌ FAIL (no output)");
        }
        server.kill();
        resolve(passed);
      }, 500);
    }, 200);
  });
}

async function runTests() {
  console.log("🧪 Helm Phase 6 & 7 Test Suite");
  console.log("Testing Budget Management, Forecasting, and Analytics");

  // Phase 6 Tests: Budget Management
  console.log("\n📊 PHASE 6: BUDGET MANAGEMENT & ALERTS");
  const results = [];

  results.push(await runTest("Set Budget to $20 daily", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "helm:set-budget",
      arguments: { daily: 20.0 },
    },
  }));

  results.push(await runTest("Set Warning Threshold to 70%", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "helm:set-budget",
      arguments: { warningThreshold: 70 },
    },
  }));

  results.push(await runTest("Set Critical Threshold to 90%", {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "helm:set-budget",
      arguments: { criticalThreshold: 90 },
    },
  }));

  results.push(await runTest("Get Budget Warning with new config", {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "helm:budget-warning",
      arguments: {},
    },
  }));

  results.push(await runTest("Get Alerts (empty initially)", {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: {
      name: "helm:alerts",
      arguments: {},
    },
  }));

  results.push(await runTest("Get Last Alert Only", {
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: {
      name: "helm:alerts",
      arguments: { last: true },
    },
  }));

  // Phase 7 Tests: Analytics & Forecasting
  console.log("\n📈 PHASE 7: ANALYTICS & FORECASTING");

  results.push(await runTest("Cost Forecast - Burn Rate Analysis", {
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: {
      name: "helm:cost-forecast",
      arguments: {},
    },
  }));

  results.push(await runTest("Quality Metrics - Cost Efficiency Analysis", {
    jsonrpc: "2.0",
    id: 8,
    method: "tools/call",
    params: {
      name: "helm:quality-metrics",
      arguments: {},
    },
  }));

  // Integration: List all tools
  console.log("\n🔧 INTEGRATION TESTS");

  results.push(await runTest("List All Available Tools (Phase 4-7)", {
    jsonrpc: "2.0",
    id: 9,
    method: "tools/list",
    params: {},
  }));

  // Cleanup
  results.push(await runTest("Clear All Alerts", {
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: {
      name: "helm:alerts",
      arguments: { clear: true },
    },
  }));

  const passed = results.filter(Boolean).length;
  const failed = results.length - passed;
  console.log(`\n[Summary] ${passed} passed, ${failed} failed`);
  if (failed > 0 || passed === 0) {
    process.exit(1);
  }
  console.log("\n✅ All Phase 6 & 7 tests passed!");
  console.log("\n📋 SUMMARY:");
  console.log("  Phase 6 (Budget Management):");
  console.log("    ✅ helm:set-budget — Set daily budget and thresholds");
  console.log("    ✅ helm:budget-warning — Check budget status with configurable alerts");
  console.log("    ✅ helm:alerts — View and manage budget alerts");
  console.log("  Phase 7 (Analytics):");
  console.log("    ✅ helm:cost-forecast — Analyze burn rate and budget exhaustion");
  console.log("    ✅ helm:quality-metrics — Analyze model cost-effectiveness");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
