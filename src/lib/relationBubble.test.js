/**
 * 관계 말풍선의 말과 상태 맞추기(설계 23번 3단계, 2026-12-08).
 *
 * 실제 사례: 「자료구조 1차 훑기」를 12/8 화 19:00으로 옮겼더니 12/8 화 14:00 자료구조 시험 뒤가 됐다.
 */
import { describe, expect, it } from 'vitest';
import { askText, canSearch, entryOf, factLine, markText, shortName, syncEntries } from './relationBubble.js';

const late = {
  code: 'LATE', kind: 'BEFORE', name: '자료구조 시험', targetAt: '2026-12-08T14:00:00',
  message: '자료구조 시험(12/8 화 14:00) 뒤예요', relationId: 11, key: '11@2026-12-08T14:00', acknowledged: false,
};
const early = {
  code: 'EARLY', kind: 'AFTER', name: '알고리즘 수업', targetAt: '2026-12-09T12:00:00',
  message: '알고리즘 수업(12/9 수 10:00~12:00) 전이에요', relationId: 12, key: '12@2026-12-09T12:00', acknowledged: false,
};
const gone = {
  code: 'MISSING', kind: 'BEFORE', name: '과제 2', targetAt: '2026-12-10T00:00:00',
  message: '과제 2 — 일정이 없어졌어요', relationId: 13, key: '13@2026-12-10T00:00', acknowledged: false,
};
const item = { executionItemId: 7, title: '자료구조 1차 훑기', scheduledDate: '2026-12-08', startTime: '19:00', endTime: '20:00' };

describe('관계 말풍선의 말', () => {
  it('첫 줄은 서버 문장을 이어 쓰고, 블록 표시는 이름의 마지막 낱말과 어느 쪽인지다', () => {
    expect(factLine([late, early])).toBe('자료구조 시험(12/8 화 14:00) 뒤예요 · 알고리즘 수업(12/9 수 10:00~12:00) 전이에요.');
    expect(factLine([])).toBeNull();
    expect(markText([late])).toBe('시험 뒤');
    expect(markText([early, late])).toBe('수업 전 외 1');
    expect(markText([gone])).toBe('과제 2 없어짐');
    expect(markText([{ ...late, name: null }])).toBe('마감 뒤');
    expect(markText([{ ...gone, name: null }])).toBe('일정 없어짐');
    expect(markText([])).toBeNull();
  });

  it('이름은 마지막 낱말로 줄이되 숫자·한 글자로 끝나면 앞 낱말까지 쓴다', () => {
    expect(shortName('자료구조 시험')).toBe('시험');
    expect(shortName('과제 2')).toBe('과제 2');
    expect(shortName('중간 고사 A')).toBe('고사 A');
    expect(shortName('  ')).toBeNull();
    expect(shortName(null)).toBeNull();
  });

  it('대상이 없어진 관계만 어긋났으면 다른 자리를 찾지 않는다', () => {
    expect(canSearch([gone])).toBe(false);
    expect(canSearch([gone, late])).toBe(true);
    expect(canSearch([])).toBe(false);
  });

  it('AI에게 묻는 글은 사용자 말투로, 조사를 받침에 맞춘다', () => {
    expect(askText(item, [late])).toBe(
      '「자료구조 1차 훑기」를 12/8(화) 19:00~20:00로 옮겼더니 자료구조 시험(12/8 화 14:00) 뒤가 됐어. 어떻게 하면 좋을까?',
    );
    expect(askText({ ...item, title: '복습' }, [early])).toBe(
      '「복습」을 12/8(화) 19:00~20:00로 옮겼더니 알고리즘 수업이 끝나기(12/9 수 12:00) 전이 됐어. 어떻게 하면 좋을까?',
    );
    expect(askText(item, [gone])).toContain('과제 2가 일정에서 없어졌어');
    expect(askText(item, [{ ...late, name: null }])).toContain('정한 시각(12/8 화 14:00)보다 늦게 끝나게 됐어');
  });
});

describe('관계 말풍선의 상태', () => {
  it('알고 둔 것만 어긋났으면 흐린 표시, 새로 어긋난 것이 있으면 그것만 말한다', () => {
    expect(entryOf([], 1)).toBeNull();
    expect(entryOf([{ ...late, acknowledged: true }], 1)).toEqual({
      issues: [{ ...late, acknowledged: true }], kept: true, status: null, token: 1,
    });
    expect(entryOf([{ ...late, acknowledged: true }, early], 2)).toEqual({ issues: [early], kept: false, status: null, token: 2 });
  });

  it('다시 읽어도 같은 안내면 열린 말풍선의 AI 답을 지키고, 달라졌거나 이 주에 없으면 서버 기준으로 바꾼다', () => {
    let token = 100;
    const next = () => { token += 1; return token; };
    const asking = { issues: [late], kept: false, status: 'suggested', sentence: '시험 전 빈 곳: …', token: 5 };
    const prev = new Map([[7, asking], [8, { issues: [late], kept: false, status: null, token: 6 }]]);
    const items = [
      { executionItemId: 7, relations: [{ relationId: 11, issue: late }] },
      { executionItemId: 9, relations: [{ relationId: 21, issue: { ...early, acknowledged: true } }] },
      { executionItemId: 10, relations: [{ relationId: 31 }] },
      { executionItemId: 12 },
    ];

    const synced = syncEntries(prev, items, next);

    expect(synced.get(7)).toBe(asking);
    expect(synced.has(8)).toBe(false);
    expect(synced.get(9)).toMatchObject({ kept: true, status: null, token: 101 });
    expect(synced.has(10)).toBe(false);
    expect(synced.has(12)).toBe(false);

    const moved = syncEntries(synced, [{ executionItemId: 7, relations: [{ relationId: 11, issue: { ...late, key: '11@2026-12-08T15:00' } }] }], next);
    expect(moved.get(7)).toMatchObject({ status: null, token: 102 });
  });

  it('그대로 두기 저장 전에 떠난 읽기가 같은 안내를 "알고 둠 아님"으로 가져와도 흐린 표시를 둔다. 안내가 달라졌거나 풀렸으면 읽기를 따른다', () => {
    const kept = { issues: [late], kept: true, status: null, token: 9 };
    const prev = new Map([[7, kept]]);
    const stale = [{ executionItemId: 7, relations: [{ relationId: 11, issue: late }] }];
    const next = () => 50;

    expect(syncEntries(prev, stale, next, (id) => id === 7).get(7)).toBe(kept);
    expect(syncEntries(prev, stale, next).get(7)).toMatchObject({ kept: false, token: 50 });
    // 다른 블록을 옮겨 관계가 풀렸다 · 시험 시각이 바뀌어 다른 안내가 됐다 · 이 주에서 빠졌다
    expect(syncEntries(prev, [{ executionItemId: 7, relations: [{ relationId: 11 }] }], next, () => true).has(7)).toBe(false);
    const moved = [{ executionItemId: 7, relations: [{ relationId: 11, issue: { ...late, key: '11@2026-12-08T15:00' } }] }];
    expect(syncEntries(prev, moved, next, () => true).get(7)).toMatchObject({ kept: false, token: 50 });
    expect(syncEntries(prev, [], next, () => true).has(7)).toBe(false);
  });
});
