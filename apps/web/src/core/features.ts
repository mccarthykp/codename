// The Node domain tests exercise the complete product. Vite supplies the
// immutable release selection before resolving optional implementation files.
export type Feature = 'agent' | 'relay' | 'procurement' | 'finance' | 'people' | 'orgChart'
export type Features = Readonly<Record<Feature, boolean>>
declare const __CODENAME_FEATURES__: Features
export const features: Features = typeof __CODENAME_FEATURES__ === 'undefined'
  ? {agent:true, relay:true, procurement:true, finance:true, people:true, orgChart:true}
  : __CODENAME_FEATURES__
