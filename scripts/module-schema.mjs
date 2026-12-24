// The registry is the only place to add a data source or expose a field.
// Emit a portable JSON Schema for both the preview and the Go policy check.
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import Ajv from 'ajv'

const refs = new URL('../apps/web/design-system/workspace-ui-composer/references/', import.meta.url)
const load = async file => JSON.parse(await readFile(new URL(file + '.json', refs), 'utf8'))
const registry = await load('registry')
const {sources, templates, components, icons, limits, schemaVersion, designSystemVersion} = registry
const foundations = await load('../../foundations.tokens')
assert.equal(designSystemVersion, foundations.$extensions['codename.design'].version)
assert.deepEqual(registry.actions, [], 'Write operations require a new contract and a trusted executor')
const permissions = [...new Set(Object.values(sources).flatMap(item => item.permissions))]
const object = (properties, required = Object.keys(properties)) => ({
  type:'object', properties, required, additionalProperties:false,
})
const array = (items, maxItems) => ({type:'array', items, minItems:1, maxItems, uniqueItems:true})
const label = maxLength => ({
  type:'string', minLength:1, maxLength,
  pattern:'^[^<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$',
})
const ref = name => ({$ref:'#/definitions/' + name})
const definitions = {}
for (const [name, {source, options}] of Object.entries(components)) {
  const component = components[name]
  assert.equal(component.version, schemaVersion, name + ' must declare its contract version')
  assert(component.render && component.description && component.responsive)
  if (!source) continue
  const alternatives = Object.entries(sources).filter(([,data]) => data.kind === source)
  assert(alternatives.length, 'No registered source for ' + name)
  definitions[name] = {oneOf:alternatives.map(([dataSource, data]) => {
    assert(data.permissions.length > 0)
    const common = {type:{const:name}, dataSource:{const:dataSource}}
    if (source === 'metric') return object({...common, label:label(48), format:{const:data.format}})
    const properties = {...common, title:label(72)}
    if (source === 'activity') return object(properties)
    assert(['table', 'record'].includes(source))
    const fields = Object.entries(data.fields).map(([field, format]) =>
      object({field:{const:field}, label:label(40), format:{const:format}},
        format === 'text' ? ['field','label'] : ['field','label','format']))
    properties[source === 'table' ? 'columns' : 'fields'] = array({oneOf:fields}, Math.min(fields.length,limits.columns))
    const required = Object.keys(properties)
    for (const option of options ?? []) properties[option] = {type:'boolean'}
    return object(properties, required)
  })}
}
definitions['metric-grid'] = object({
  type:{const:'metric-grid'}, columns:{const:'auto'},
  children:array(ref(components['metric-grid'].children),limits.metrics),
})
const layouts = Object.entries(templates).map(([type,names]) => {
  for (const name of names) assert(Object.hasOwn(definitions,name) && !components[name].parent)
  return object({
    type:{const:type},
    sections:array({oneOf:names.map(ref)},Math.min(limits.sections,names.length)),
  })
})
const schema = {
  $schema:'http://json-schema.org/draft-07/schema#',
  title:'codename read-only workspace module',
  ...object({
    schemaVersion:{const:schemaVersion}, designSystemVersion:{const:designSystemVersion},
    module:object({
      id:{type:'string', maxLength:48, pattern:'^[a-z][a-z0-9]*(-[a-z0-9]+)*$'},
      name:label(60), description:label(160), icon:{enum:icons},
      requiredPermissions:array({enum:permissions}, permissions.length),
      layout:{oneOf:layouts},
    }, ['id','name','icon','requiredPermissions','layout']),
  }),
  definitions,
}
const validate = new Ajv({strict:true, ownProperties:true}).compile(schema)
for (const example of ['supplier-performance','purchase-summary']) {
  assert(validate(await load(example)), example + ' sample violates the registry')
}
const file = new URL('module.schema.json', refs)
// Go's regexp engine and JS both accept literal code points. Keep the JSON
// file reviewable by escaping directional controls at the serialization layer.
const text = JSON.stringify(schema, null, 2)
  .replace(/[\u007f\u202a-\u202e\u2066-\u2069]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0')) + '\n'
if (process.argv.includes('--check')) {
  assert.equal((await readFile(file,'utf8')).replace(/\r\n/g,'\n'),text,'Run npm run design:tokens to refresh the schema')
} else await writeFile(file,text)
console.log('Validated module schema v' + schemaVersion + ' and both preview examples')
