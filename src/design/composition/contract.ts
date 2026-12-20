import Ajv from 'ajv'
import registry from '../../../design-system/workspace-ui-composer/references/registry.json'
import schema from '../../../design-system/workspace-ui-composer/references/module.schema.json'

export type SourceId = keyof typeof registry.sources
export type Field = {field: string; label: string; format?: string}
export type Metric = {type: 'metric-card'; label: string; dataSource: SourceId; format: string}
type Grid = {type: 'metric-grid'; columns: 'auto'; children: Metric[]}
export type Table = {
  type: 'data-table'; title: string; dataSource: SourceId; columns: Field[]
  searchable?: boolean; sortable?: boolean; filterable?: boolean
}
type Detail = {type: 'record-detail'; title: string; dataSource: SourceId; fields: Field[]}
type Activity = {type: 'activity-feed'; title: string; dataSource: SourceId}
type Section = Grid | Table | Detail | Activity
interface Specification {
  schemaVersion: number
  designSystemVersion: string
  module: {
    id: string
    name: string
    description?: string
    icon: string
    requiredPermissions: string[]
    layout: {type: keyof typeof registry.templates; sections: Section[]}
  }
}

// Compiled once from the checked-in contract. No schema or callback is ever
// supplied by the generated document. This validator is for the preview only.
const conforms = new Ajv({strict:true, ownProperties:true}).compile<Specification>(schema)
const chars = new TextEncoder()
type Result = {ok: true; module: Specification['module']} | {ok: false; reason: string}
const invalid = (reason: string): Result => ({ok:false, reason})
const distinct = (items: string[]) => new Set(items).size === items.length
const validLabel = (text: string) => text.trim().length > 0 && text === text.trim()

// The caller supplies grants separately. A spec cannot grant itself access,
// choose its tenant, issue a query, make a network request or invoke an action.
export function validateModule(input: string, grants: ReadonlySet<string>): Result {
  const max = registry.limits.bytes
  if (input.length > max || chars.encode(input).length > max) return invalid('The module exceeds the preview size limit.')
  let parsed: unknown
  try { parsed = JSON.parse(input) } catch { return invalid('Check the JSON syntax.') }
  if (!conforms(parsed)) {
    const errors = conforms.errors ?? []
    const error = errors.find(item => item.keyword === 'additionalProperties') ??
      errors.reduce((best, item) => item.instancePath.length > best.instancePath.length ? item : best, errors[0])
    return invalid('Check the registered fields and version at ' + (error?.instancePath || 'the document root') + '.')
  }
  const {module} = parsed
  const {sections} = module.layout
  if (!validLabel(module.name) || (module.description && !validLabel(module.description))) {
    return invalid('Use a name and description without surrounding whitespace.')
  }
  if (!distinct(sections.map(section => section.type))) return invalid('Use each section once.')
  if (module.layout.type === 'detail' && sections[0].type !== 'record-detail') {
    return invalid('Start a detail view with its record.')
  }
  const required = new Set<string>()
  for (const section of sections) {
    if (section.type !== 'metric-grid' && !validLabel(section.title)) return invalid('Give each section a title.')
    const fields = section.type === 'data-table' ? section.columns :
      section.type === 'record-detail' ? section.fields : section.type === 'metric-grid' ? section.children : []
    const ids = fields.map(field => 'field' in field ? field.field : field.dataSource)
    const labels = fields.map(field => field.label.toLowerCase())
    if (!distinct(ids) || !distinct(labels) || !labels.every(validLabel)) {
      return invalid('Use unique fields and distinct, nonempty labels within a section.')
    }
    if (section.type === 'data-table' && section.filterable) {
      const source = registry.sources[section.dataSource]
      if (!('filter' in source) || !ids.includes(source.filter)) return invalid('Include the field used for filtering.')
    }
    for (const item of section.type === 'metric-grid' ? section.children : [section]) {
      for (const grant of registry.sources[item.dataSource].permissions) required.add(grant)
    }
  }
  const declared = module.requiredPermissions
  if (!required.size || required.size !== declared.length || !distinct(declared) || !declared.every(grant => required.has(grant))) {
    return invalid('Declare precisely the permissions required by the selected sources.')
  }
  if (declared.some(grant => !grants.has(grant))) return invalid('This preview does not have access to the requested data.')
  return {ok:true, module}
}

export { registry }
