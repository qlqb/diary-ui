import { createContext } from 'react';

/**
 * 실행 항목의 작업 공간을 여는 길. 셸(MainShell)이 제공하고, 오늘·계획·일정·프로젝트의 항목 줄이 같은 것을 쓴다 —
 * 화면마다 따로 여는 창을 두지 않는다(같은 실행 항목, 같은 작업 공간).
 *
 * 같이 공부로 들어가는 길도 여기에 있다. 들어가는 곳은 여럿이고(오늘의 "지금" 줄, 항목 작업 공간, 프로젝트의
 * 「이어하기」, 학습 지도의 주제) 닿는 곳은 하나다.
 *   open(executionItemId)   항목 작업 공간을 연다
 *   study(item)             그 실행 항목으로 같이 공부한다. 과목이 없는 항목이면 아무 일도 하지 않고 false
 *   studyTopic(topic)       학습 지도의 주제로 같이 공부한다({ topicId, title, courseId, ... })
 *   studyingId              지금 같이 공부 중인 실행 항목 id(없으면 null)
 *   studiedIds              이번에 한 번이라도 같이 공부로 들어갔던 실행 항목 id들(Set)
 */
export const ItemWorkspaceContext = createContext(null);
