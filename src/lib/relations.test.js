import { describe, it, expect } from 'vitest';
import { relationLine, relationNoticeOf, relationWhen, withoutRelationIssues } from './relations.js';

describe('관계 문장(서버 RelationText와 같은 말)', () => {
  it('앞 관계는 이름(시작 시각) 전, 이름이 없으면 시각만', () => {
    expect(relationLine({ kind: 'BEFORE', label: '자료구조 시험', targetStartAt: '2026-12-08T14:00:00' }))
      .toBe('자료구조 시험(12/8 화 14:00) 전');
    expect(relationLine({ kind: 'BEFORE', targetStartAt: '2026-12-09T18:00:00' })).toBe('12/9 수 18:00 전');
    // AI가 붙인 이름이 없으면 대상의 원래 이름
    expect(relationLine({ kind: 'BEFORE', targetTitle: '자료구조', targetStartAt: '2026-12-08T14:00:00' }))
      .toBe('자료구조(12/8 화 14:00) 전');
  });

  it('뒤 관계는 대상의 시작~끝, 같은 날이면 끝은 시각만', () => {
    expect(relationLine({
      kind: 'AFTER', label: '자료구조 수업', targetStartAt: '2026-12-08T14:00:00', targetEndAt: '2026-12-08T17:00:00',
    })).toBe('자료구조 수업(12/8 화 14:00~17:00) 뒤');
  });

  it('0시 경계는 전날 24:00으로 적는다(날짜만 있는 과제 마감)', () => {
    expect(relationWhen('2026-12-09T00:00:00')).toBe('12/8 화 24:00');
    expect(relationLine({ kind: 'BEFORE', label: '과제 2', targetStartAt: '2026-12-09T00:00:00' }))
      .toBe('과제 2(12/8 화 24:00) 전');
  });

  it('시각을 모르면 문장을 만들지 않는다', () => {
    expect(relationLine({ kind: 'BEFORE', label: '시험' })).toBeNull();
    expect(relationLine(null)).toBeNull();
  });
});

describe('옮긴 뒤 안내', () => {
  it('어긋난 관계가 있으면 제목과 문장을, 없으면 null', () => {
    const moved = {
      executionItemId: 1, title: '자료구조 1차 훑기',
      relationIssues: [{ code: 'LATE', message: '자료구조 시험(12/8 화 14:00) 뒤예요' }],
    };
    expect(relationNoticeOf({ title: '옛 제목' }, moved))
      .toEqual({ title: '자료구조 1차 훑기', messages: ['자료구조 시험(12/8 화 14:00) 뒤예요'] });
    expect(relationNoticeOf({ title: 'x' }, { title: 'x' })).toBeNull();
    expect(relationNoticeOf({ title: 'x' }, { title: 'x', relationIssues: [] })).toBeNull();
  });

  it('화면 상태에 넣을 항목에서는 일회성 안내를 뗀다', () => {
    const moved = { executionItemId: 1, title: 'a', relationIssues: [{ message: 'm' }] };
    expect(withoutRelationIssues(moved)).toEqual({ executionItemId: 1, title: 'a' });
    const plain = { executionItemId: 2 };
    expect(withoutRelationIssues(plain)).toBe(plain);
  });
});
