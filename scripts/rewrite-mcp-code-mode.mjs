const TYPE_NAMES = new Map([
  ['string', 'string'],
  ['integer', 'number'],
  ['number', 'number'],
  ['boolean', 'boolean'],
  ['null', 'null'],
]);

function pascalCase(value) {
  return String(value)
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('') || 'Tool';
}

function camelCase(value) {
  const name = pascalCase(value);
  return name[0].toLowerCase() + name.slice(1);
}

function schemaType(schema, level) {
  if (!schema) return 'unknown';
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(' | ') || 'never';
  if (schema.oneOf || schema.anyOf) {
    return [...(schema.oneOf || []), ...(schema.anyOf || [])].map((item) => schemaType(item, level)).join(' | ');
  }
  if (schema.allOf) return schema.allOf.map((item) => schemaType(item, level)).join(' & ');
  if (schema.type === 'array') return `${schemaType(schema.items, level)}[]`;
  if (schema.type === 'object' || schema.properties) {
    const properties = Object.entries(schema.properties || {});
    if (!properties.length && schema.additionalProperties) {
      return `Record<string, ${schemaType(schema.additionalProperties, level)}>`;
    }
    const required = new Set(schema.required || []);
    const fields = properties.map(([key, value]) => {
      const optional = required.has(key) ? '' : '?';
      const property = /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
      return `${property}${optional}: ${schemaType(value, level + 1)}`;
    });
    return `{ ${fields.join('; ')} }`;
  }
  const base = TYPE_NAMES.get(schema.type) || 'unknown';
  return schema.nullable ? `${base} | null` : base;
}

export function jsonSchemaToTypeScript(schema) {
  return schemaType(schema, 0);
}

export function generateCodeModeStubs(tools) {
  return tools.map((tool) => {
    const typeName = pascalCase(tool.name);
    const input = jsonSchemaToTypeScript(tool.inputSchema);
    const output = jsonSchemaToTypeScript(tool.outputSchema || {});
    return [
      `export type ${typeName}Input = ${input};`,
      `export type ${typeName}Output = ${output};`,
      `export declare function ${camelCase(tool.name)}(input: ${typeName}Input): Promise<${typeName}Output>;`,
    ].join('\n');
  }).join('\n\n') + '\n';
}
