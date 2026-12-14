# rewrite-mcp Claude Projects MCP and hook boundary 
 
## MCP configuration boundary 
Claude project MCP discovery is represented by the repository-root .mcp.json. The checked-in .claude/mcp.json is retained as the legacy copy and must remain schema-parallel. Both files contain only mcpServers and server launch fields. 
 
## Hook boundary 
Hooks belong in .claude/settings.json or the selected user/project settings layer. They must not be placed in .mcp.json or .claude/mcp.json. No hook configuration is present in this tree, so this audit verifies the boundary rather than claiming live hook execution. 
 
## Verification 
tests/trm-card-20261209-ai-03.test.mjs checks JSON parity, rejects hook keys, and requires this RFC, registry, and receipt. 
