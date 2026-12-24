import type { SkillReference, SkillSubmission } from '../../core'

export type SubmissionStatus = 'pending' | SkillSubmission['decision']
export const submissionLabel: Record<SubmissionStatus, string> = {
  pending:'Sent for review', promoted:'Promoted', declined:'Declined',
}

export function skillDescription(skill: SkillReference) {
  if ('instructions' in skill) return skill.instructions
  return skill.description || 'Instructions are unavailable for this earlier submission.'
}
