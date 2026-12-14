import test from 'node:test' 
import assert from 'node:assert/strict' 
import fs from 'node:fs' 
import path from 'node:path' 
import { fileURLToPath } from 'node:url' 
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') 
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')) 
test('MCP schema parity excludes hooks', function() { 
const project = readJson('.mcp.json') 
const legacy = readJson('.claude/mcp.json') 
assert.deepEqual(project, legacy) 
assert.deepEqual(Object.keys(project), ['mcpServers']) 
for (const server of Object.values(project.mcpServers)) { 
assert.equal(typeof server.command, 'string') 
assert.ok(Array.isArray(server.args)) 
assert.equal(typeof server.env, 'object') 
assert.equal(Object.hasOwn(server, 'hooks'), false) 
} 
}) 
test('audit registry and receipt record hook boundary', function() { 
const policy = fs.readFileSync(path.join(root, 'docs/research/rewrite-mcp-claude-projects-boundary.md'), 'utf8') 
const registry = readJson('docs/research/rewrite-mcp-audit-registry.json') 
const receipt = readJson('docs/research/rewrite-mcp-audit-receipt.json') 
assert.equal(policy.includes('MCP configuration boundary'), true) 
assert.equal(policy.includes('.claude/settings.json'), true) 
assert.equal(registry.status, 'verified') 
assert.equal(receipt.status, 'complete') 
})
