import { memo, useSyncExternalStore } from 'react'
import { Box } from 'lucide-react'
import { noticeSkill, repository, type SkillMessage, type SkillNoticeLink } from '../../core'
import { Button } from '../../design/controls'
import { OverlayPresence } from '../../shell/OverlayPresence'
import { useButtonHold } from '../../shell/useButtonHold'
import { MessageHeading } from '../relay/RelayMessage'
import { SkillPreview, useSkillPreview } from './SkillPreview'
import { SearchText, type ThreadMatches } from '../relay/ThreadSearch'

type Props = {
  notice:SkillMessage
  userId:string
  time:string
  prefix:string
  open:(link:SkillNoticeLink) => void
  matches?:ThreadMatches
}

export const RelaySkillNotice = memo(function RelaySkillNotice({notice,userId,time,prefix,open,matches}:Props) {
  const target = useSyncExternalStore(repository.subscribe, () => noticeSkill(repository.getSnapshot(),userId,notice))
  const preview = useSkillPreview()
  const press = useButtonHold(() => {
    preview.dismiss()
    if (target) open({skillNoticeId:notice.id,skillId:target.id})
  }, preview.tap)
  const destination = target && ('userId' in target ? 'Edit personal skill' :
    'enabledFor' in target ? 'Review promotion candidate' :
    'decision' in target ? 'View skill in History' : 'View workspace skill')
  let offset = 0
  const body = notice.parts?.map(({text,pill}) => {
    const start = offset
    offset += text.length
    if (!pill) return <SearchText key={start} text={text} matches={matches} offset={start}/>
    return <Button key={start} data-skill-id={target?.id} className="chat-skill" variant="secondary" scale="small" pill disabled={!target}
      aria-haspopup="dialog" aria-description={destination ?? 'Skill unavailable'}
      onPointerOver={preview.enter} onPointerOut={preview.leave}
      onFocus={event => {
        if (event.currentTarget.matches(':focus-visible') && preview.chip !== event.currentTarget) preview.tap(event.currentTarget)
      }} onBlur={preview.dismiss}
      {...press}>
      <Box size={14} aria-hidden="true"/>
      <SearchText text={text} matches={matches} offset={start}/>
    </Button>
  }) ?? <SearchText text={notice.message} matches={matches}/>
  return <div className="thread-entry skill-notice" data-message-id={notice.id} data-interactive="false">
    <MessageHeading author="Codename" at={notice.createdAt} time={time} prefix={prefix}
      avatar={<span className="avatar" aria-hidden="true"><span className="company-logo"/></span>}/>
    <p>{body}</p>
    <OverlayPresence>
      {preview.chip && target && <SkillPreview chip={preview.chip} skill={target} showIcon
        onEnter={preview.cancel} onLeave={preview.dismiss}/>}
    </OverlayPresence>
  </div>
})
