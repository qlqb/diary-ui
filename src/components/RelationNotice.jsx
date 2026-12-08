import { Button } from '@mantine/core';
import { AlertTriangle } from 'lucide-react';

/**
 * 옮긴 뒤 관계 안내(설계 23번 2단계). 옮기기를 막지 않는다 — 새 자리가 계획 때 건 관계("자료구조 시험 전")를 어기면 그 사실만
 * 한 줄로 알리고, 닫을 수 있다. 오류 줄(view-error)과 다른 모양이다: 실패가 아니라 알림이다.
 *
 * @param notice { title, messages } — lib/relations.js의 relationNoticeOf가 만든다. 없으면 아무것도 그리지 않는다
 */
export default function RelationNotice({ notice, onClose }) {
  if (!notice) return null;
  return (
    <div className="relation-notice" role="status">
      <AlertTriangle size={15} aria-hidden="true" className="relation-notice-icon" />
      <span>
        <strong>{notice.title}</strong> — {notice.messages.join(' · ')}. 그대로 둬도 돼요.
      </span>
      <Button variant="subtle" color="gray" size="xs" type="button" onClick={onClose}>닫기</Button>
    </div>
  );
}
