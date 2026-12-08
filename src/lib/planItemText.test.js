import { describe, expect, it } from 'vitest';
import { actionOf, doneCriteriaOf, splitTitle, startSourceLine } from './planItemText.js';

describe('splitTitle — 제목을 과목과 내용으로', () => {
  const titles = { 3: '자료구조' };
  it('제목이 과목 이름으로 시작하면 떼어 낸 나머지가 내용이다', () => {
    expect(splitTitle({ title: '자료구조 · 힙 정리', courseId: 3 }, titles)).toEqual({ subject: '자료구조', detail: '힙 정리' });
  });
  it('과목이 있는데 제목이 다르게 시작하면 제목 전체가 내용이다', () => {
    expect(splitTitle({ title: '힙 정리', courseId: 3 }, titles)).toEqual({ subject: '자료구조', detail: '힙 정리' });
  });
  it('과목이 없으면 첫 " · " 앞이 과목이다', () => {
    expect(splitTitle({ title: '영어회화 · 스크립트 · 2회', courseId: null }, titles))
      .toEqual({ subject: '영어회화', detail: '스크립트 · 2회' });
  });
  it('나눌 것이 없으면 제목 전체가 과목이고 내용은 없다', () => {
    expect(splitTitle({ title: '산책', courseId: null }, titles)).toEqual({ subject: '산책', detail: null });
    expect(splitTitle({ title: '자료구조', courseId: 3 }, titles)).toEqual({ subject: '자료구조', detail: null });
  });
});

describe('planItemText', () => {
  it('합쳐 저장된 설명에서 행동만 떼어 낸다', () => {
    expect(actionOf('예제 3-2를 따라 치고 조건만 바꿔 실행 · 완료: 출력이 교재와 같다', '출력이 교재와 같다'))
      .toBe('예제 3-2를 따라 치고 조건만 바꿔 실행');
  });
  it('설명이 완료 기준뿐이면 행동이 없다', () => {
    expect(actionOf('출력이 교재와 같다', '출력이 교재와 같다')).toBeNull();
    expect(actionOf(' · 완료: 출력이 같다', '출력이 같다')).toBeNull();
  });
  it('완료 꼬리가 없으면 설명 전체가 행동이다', () => {
    expect(actionOf('스택 push/pop을 손으로 추적', '표를 채운다')).toBe('스택 push/pop을 손으로 추적');
  });
  it('완료 기준이 따로 없으면 설명에서 읽는다', () => {
    expect(doneCriteriaOf('풀기 · 완료: 3문제 정답', null)).toBe('3문제 정답');
  });
  it('시작 자료는 파일이 바뀌었으면 그렇다고 말한다', () => {
    expect(startSourceLine({ filename: 'a.pdf', locator: 'p.3', state: 'AVAILABLE' })).toBe('a.pdf · p.3');
    expect(startSourceLine({ filename: 'a.pdf', locator: 'p.3', state: 'CHANGED' })).toMatch(/파일이 바뀌었어요/);
  });
});
