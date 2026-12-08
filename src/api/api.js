/**
 * API 서비스 모듈
 * Spring Boot 백엔드와 통신하는 함수들
 */

/**
 * 백엔드 주소. 기본은 로컬 8081이고, 다른 포트에서 띄운 서버를 붙일 때만
 * VITE_API_BASE_URL로 덮어쓴다(예: 개발 중 두 인스턴스를 동시에 띄우는 경우).
 */
const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL ?? 'http://localhost:8081/api';

const TOKEN_KEY = 'token';

const getToken = () => {
    return localStorage.getItem(TOKEN_KEY);
};

const setToken = (token) => {
    localStorage.setItem(TOKEN_KEY, token);
};

const removeToken = () => {
    localStorage.removeItem(TOKEN_KEY);
};

const getTodayString = () => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
};

/**
 * 공통 API 요청 함수
 */
async function request(url, options = {}) {
    const token = getToken();

    // null undefined 방어와 options.header를 스프레드해서 집어넣은 것
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
    };

    // 토큰이 있을때만 헤더에 Authorization 추가
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    // response에
    // options를 스프레드하고 headers를 덮어씀
    // 하지만 이미 위에서 options의 headers를 포함시켜놨기 때문에 options의 headers가 사라진 건 아님
    const response = await fetch(`${API_BASE_URL}${url}`, {
        ...options,
        headers,
    });

    // 삭제시에는 response.json()을 실행하면 에러가 나기 때문에 null을 반환해 함수를 종료한다
    if (response.status === 204) {
        return null;
    }

    let data = null;

    try {
        data = await response.json();
    } catch {
        data = null;
    }

    // response가 200~299일때 통과하고 아니라면 에러를 발생시킨다
    if (!response.ok) {
        /*
         * details가 문자열이면 그것이 이 상황을 설명하는 문장이다 — 서버가 ErrorCode의 일반 문구
         * 대신 "「강의슬라이드.pdf」이(가) 지워졌어요"처럼 구체적으로 말할 때 그 자리에 담긴다.
         * 구조화된 details(목록·객체)는 예전대로 err.details로만 간다.
         */
        const specific = typeof data?.details === 'string' ? data.details : null;
        const error = new Error(
            //data가 null일 경우 에러가 생기기 때문에 옵셔널 체이닝 기법을 활용
            //null일때 undefined 반환
            specific ||
            data?.message ||
            data?.error ||
            `요청 실패: ${response.status}`
        );
        /*
         * 서버가 구조화된 details를 주는 오류가 있다(반복 일정 수정이 기존 예외를 무효로
         * 만드는 409). 화면이 "무엇이 걸렸는지"를 보여주려면 그 값이 필요한데, message
         * 문자열을 파싱하는 방식은 쓰지 않는다 — 서버 문구를 다듬는 순간 화면이 깨진다.
         * 기존 호출부는 전부 err.message만 읽으므로 이 두 필드가 붙어도 영향이 없다.
         */
        error.status = response.status;
        error.code = data?.code ?? null;
        error.details = data?.details ?? null;
        throw error;
    }

    return data;
}

/**
 * 파일 업로드(multipart/form-data) 요청. Content-Type을 직접 지정하지 않는다 —
 * 브라우저가 boundary를 포함해 자동으로 설정해야 하므로, request()와 달리 JSON 헤더를 쓰지 않는다.
 */
async function requestMultipart(url, formData) {
    const token = getToken();
    const headers = {};
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${url}`, {
        method: 'POST',
        headers,
        body: formData,
    });

    let data = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }

    if (!response.ok) {
        const error = new Error(data?.message || data?.error || `요청 실패: ${response.status}`);
        // request()와 같은 필드 — 화면이 상태별(진행 중 409·한도 429)로 다르게 다룬다.
        error.status = response.status;
        error.code = data?.code ?? null;
        throw error;
    }

    return data;
}

/**
 * 파일 본문을 그대로 받는 요청. 자료 원본 열기가 쓴다.
 *
 * 파일 주소를 <a href>로 바로 걸 수 없어서 이 경로가 필요하다 — 인증이 Authorization
 * 헤더의 Bearer 토큰이라 브라우저가 스스로 여는 요청에는 실리지 않는다. 토큰을 쿼리
 * 문자열에 붙이는 방식은 쓰지 않는다(주소를 복사하는 순간 토큰이 같이 나간다).
 *
 * 실패 응답은 JSON이므로 request()와 같은 모양의 Error를 만들어 던진다.
 */
async function requestBlob(url) {
    const token = getToken();
    const headers = {};
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${url}`, { headers });

    if (!response.ok) {
        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }
        const error = new Error(data?.message || data?.error || `요청 실패: ${response.status}`);
        error.status = response.status;
        error.code = data?.code ?? null;
        throw error;
    }

    return response.blob();
}

/**
 * SSE(POST) 스트리밍 요청. AI 상담 대화 전용.
 *
 * 백엔드는 event: <name>\ndata: <json>\n\n 형식의 SSE 프레임을 내려준다
 * (message.started/message.delta/offer.ready/proposal.ready/message.completed/message.error).
 * 네이티브 EventSource는 POST 요청과 Authorization 헤더를 못 보내므로 fetch의
 * ReadableStream을 직접 읽어 프레임 경계를 스스로 찾는다.
 */
async function streamRequest(url, body, { onEvent, signal } = {}) {
    const token = getToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${url}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
    });

    if (!response.ok || !response.body) {
        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }
        throw new Error(data?.message || data?.error || `요청 실패: ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let separatorIndex;
        while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
            const rawFrame = buffer.slice(0, separatorIndex);
            buffer = buffer.slice(separatorIndex + 2);
            const frame = parseSseFrame(rawFrame);
            if (frame) {
                onEvent?.(frame.event, frame.data);
            }
        }
    }
}

function parseSseFrame(rawFrame) {
    let eventName = 'message';
    const dataLines = [];
    for (const line of rawFrame.split('\n')) {
        if (line.startsWith('event:')) {
            eventName = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
            dataLines.push(line.slice('data:'.length).trim());
        }
    }
    if (dataLines.length === 0) {
        return null;
    }
    const raw = dataLines.join('\n');
    try {
        return { event: eventName, data: JSON.parse(raw) };
    } catch {
        return { event: eventName, data: raw };
    }
}

/**
 * 인증 API
 */
export const authAPI = {
    /**
     * 회원가입
     */
    signup: async (email, password, nickname) => {
        const data = await request('/auth/signup', {
            method: 'POST',
            body: JSON.stringify({ email, password, nickname }),
        });

        if (data?.token) {
            setToken(data.token);
        }

        return data;
    },

    /**
     * 로그인
     */
    login: async (email, password) => {
        const data = await request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
        });

        if (data?.token) {
            setToken(data.token);
        }

        return data;
    },

    /**
     * 현재 로그인 사용자 조회
     */
    getCurrentUser: async () => {
        return request('/users/me');
    },

    /**
     * 로그아웃
     */
    logout: () => {
        removeToken();
    },
};

/**
 * 일기 API
 */
export const diaryAPI = {
    /**
     * 일기 목록 조회
     */
    getDiaries: (page = 1, size = 10, filter = {}) => {
        const params = new URLSearchParams();

        const {mood, favorite, keyword} = filter ?? {};

        params.append('page', page);
        params.append('size', size);

        if (mood) {
            params.append('mood', mood);
        }

        /**
         * true false가 둘다 의미 있는 값이라
         * typeof로 boolean인지 검사해서 필터링
         */
        if (typeof favorite === 'boolean') {
            params.append('favorite', favorite);
        }

        if (keyword) {
            params.append('keyword', keyword);
        }

        return request(`/diaries?${params.toString()}`);
    },

    /**
     * 일기 검색
     */
    searchDiaries: (keyword, page = 1, size = 10) => {
        const params = new URLSearchParams();

        params.append('keyword', keyword);
        params.append('page', page);
        params.append('size', size);

        return request(`/diaries/search?${params.toString()}`);
    },

    /**
     * 일기 상세 조회
     */
    getDiary: (diaryId) => {
        return request(`/diaries/${diaryId}`);
    },

    /**
     * 일기 작성
     */
    createDiary: (diaryData) => {
        return request('/diaries', {
            method: 'POST',
            body: JSON.stringify(diaryData),
        });
    },

    /**
     * 일기 수정
     */
    updateDiary: (diaryId, updateData) => {
        return request(`/diaries/${diaryId}`, {
            method: 'PUT',
            body: JSON.stringify(updateData),
        });
    },

    /**
     * 일기 삭제
     */
    deleteDiary: (diaryId) => {
        return request(`/diaries/${diaryId}`, {
            method: 'DELETE',
        });
    },

    /**
     * 즐겨찾기 토글
     */
    toggleFavorite: (diaryId) => {
        return request(`/diaries/${diaryId}/favorite`, {
            method: 'PATCH',
        });
    },

    /**
     * 수정 이력 조회
     */
    getRevisions: (diaryId) => {
        return request(`/diaries/${diaryId}/revisions`);
    },

    /**
     * 수정 이력 복구
     */
    restoreRevision: (diaryId, revisionId) => {
        return request(`/diaries/${diaryId}/revisions/${revisionId}/restore`, {
            method: 'POST',
        });
    },

    /**
     * 통계 요약
     */
    getStatisticsSummary: () => {
        return request('/diaries/statistics/summary');
    },

    /**
     * 기분별 통계
     */
    getMoodStatistics: () => {
        return request('/diaries/statistics/mood');
    },

    /**
     * 월별 통계
     */
    getMonthlyStatistics: (year) => {
        const query = year ? `?year=${year}` : '';
        return request(`/diaries/statistics/monthly${query}`);
    },

    /**
     * 연속 작성 통계
     */
    getStreakStatistics: () => {
        return request('/diaries/statistics/streak');
    },
};

/**
 * 백엔드 ExecutionItemResponse(camelCase)를 화면이 쓰는 ExecutionItemDto 모양으로 맞춘다.
 * scheduledStartAt/scheduledEndAt(ISO datetime)을 startTime/endTime('HH:mm')으로 슬라이스하고,
 * expectedMinutes/orderIndex/sourceExecutionItemId 같은 실제 컬럼명을
 * 화면이 기대하는 estimatedMinutes/displayOrder/parentExecutionItemId로 맞춘다.
 * 응답이 이미 camelCase가 아닐 경우(snake_case)에도 방어적으로 읽는다.
 */
function toFrontendExecutionItem(raw) {
    if (!raw) return raw;

    const pick = (camel, snake) => (raw[camel] !== undefined ? raw[camel] : raw[snake]);
    const toHHmm = (iso) => (iso ? String(iso).slice(11, 16) : null);

    const placementType = pick('placementType', 'placement_type');
    const scheduledStartAt = pick('scheduledStartAt', 'scheduled_start_at');
    const scheduledEndAt = pick('scheduledEndAt', 'scheduled_end_at');

    return {
        executionItemId: pick('executionItemId', 'execution_item_id'),
        userId: pick('userId', 'user_id'),
        // 어느 프로젝트의 실행인지. 화면에서 프로젝트 이름표를 붙이는 데 쓴다.
        courseId: pick('courseId', 'course_id') ?? null,
        topicId: pick('topicId', 'topic_id') ?? null,
        routineId: pick('routineId', 'routine_id') ?? null,
        parentExecutionItemId: pick('sourceExecutionItemId', 'source_execution_item_id') ?? null,
        title: raw.title,
        description: raw.description ?? null,
        placementType,
        scheduledDate: pick('scheduledDate', 'scheduled_date'),
        startTime: toHHmm(scheduledStartAt),
        endTime: toHHmm(scheduledEndAt),
        estimatedMinutes: pick('expectedMinutes', 'expected_minutes') ?? null,
        status: raw.status,
        // isFixed는 "이동·축소·보류 등을 제한하는 잠금 속성"이고 placementType(TIME_FIXED=
        // 시작·종료 시각이 정해진 배치 형식)과는 별개 개념이다. 백엔드 execution_items에는
        // 아직 그 잠금 속성을 담는 컬럼이 없으므로 placementType에서 추론하지 않는다 —
        // TIME_FIXED 항목도 완료·이동·축소가 막히면 안 된다.
        isFixed: false,
        priority: raw.priority,
        displayOrder: pick('orderIndex', 'order_index') ?? 0,
        originType: pick('originType', 'origin_type'),
        modifiedAfterCreation: !!pick('modifiedAfterCreation', 'modified_after_creation'),
        version: raw.version,
        createdAt: pick('createdAt', 'created_at'),
        updatedAt: pick('updatedAt', 'updated_at'),
        // (2026-12-08, 설계 23번 3단계) 일정 탭 조회(withRelations)·옮기기 응답에만 온다 — 관계 줄과 블록 표시("시험 뒤")가 쓴다.
        ...(Array.isArray(raw.relations) ? { relations: raw.relations } : {}),
    };
}

/**
 * ExecutionItem API. Today/Execution 화면의 공식 실행 원본이다.
 */
export const executionItemAPI = {
    getTodayString,

    /**
     * 실행 항목 하나의 작업 공간: 할 일·완료 기준·시작 자료·안내·시작 도움·기록. 모델을 부르지 않는다.
     * item은 목록과 같은 모양으로 바꿔 준다 — 오늘·계획·일정이 같은 항목을 본다.
     */
    workspace: async (executionItemId) => {
        const data = await request(`/execution-items/${executionItemId}/workspace`);
        return data ? { ...data, item: toFrontendExecutionItem(data.item) } : data;
    },

    /** "어디서 시작할지 모르겠어요". 항목의 범위·시간은 바꾸지 않는다(모델 1회). */
    requestStartHelp: (executionItemId, kind, text) =>
        request(`/execution-items/${executionItemId}/start-help`, { method: 'POST', body: JSON.stringify({ kind, text }) }),

    /** 기록의 "어떻게 했나"만 고친다. 결과·분량은 그대로다. 보이는 값을 모두 보낸다(빈 값은 지운다). */
    updateRecordReflection: (executionRecordId, { supportLevel = null, stuckStep = null, blockerKind = null, note = null }) =>
        request(`/execution-items/records/${executionRecordId}`, {
            method: 'PATCH', body: JSON.stringify({ supportLevel, stuckStep, blockerKind, note }),
        }),

    /** 날짜별 실행 조각 조회 */
    getByDate: async (date) => {
        const params = new URLSearchParams({ date });
        const data = await request(`/execution-items?${params.toString()}`);
        return (data ?? []).map(toFrontendExecutionItem);
    },

    /** 프로젝트에 속한 실행 조각(지난 7일 ~ 앞으로 14일 + 날짜 미정) */
    getByCourse: async (courseId, today) => {
        const params = new URLSearchParams(today ? { today } : {});
        const data = await request(`/execution-items/by-course/${courseId}?${params.toString()}`);
        return (data ?? []).map(toFrontendExecutionItem);
    },

    /** 실제로 일어난 결과(기록 화면). 실행 조각이 아니라 execution_records를 본다 */
    getRecords: (startDate, endDate) => {
        const params = new URLSearchParams({ startDate, endDate });
        return request(`/execution-items/records?${params.toString()}`);
    },

    /** 날짜 범위 실행 조각 조회 (주간 시간표용). getByDate와 같은 원본을 여러 날짜에 걸쳐 투영한다 */
    /**
     * 날짜 범위 조회.
     *
     * includeUnscheduled=true면 아직 날짜를 정하지 않은 항목도 함께 온다 — 계획 기간이
     * 이 범위와 겹치는 것들이다. 주간 시간표는 날짜 칸에 그리므로 이 값을 켜지 않는다
     * (날짜 없는 항목은 놓을 자리가 없다). 계획 화면만 켠다.
     */
    getByDateRange: async (startDate, endDate, includeUnscheduled = false, options = {}) => {
        const params = new URLSearchParams({ startDate, endDate });
        if (includeUnscheduled) params.append('includeUnscheduled', 'true');
        // (3단계) 일정 탭만 켠다 — 항목마다 관계와 지금 자리의 어긋남(알고 뒀는지 포함)이 실린다.
        if (options.withRelations) params.append('withRelations', 'true');
        const data = await request(`/execution-items/range?${params.toString()}`);
        return (data ?? []).map(toFrontendExecutionItem);
    },

    /** 기준일 이전, 아직 결론 나지 않은 항목 조회 */
    getPending: async (beforeDate) => {
        const params = new URLSearchParams({ beforeDate });
        const data = await request(`/execution-items/pending?${params.toString()}`);
        return (data ?? []).map(toFrontendExecutionItem);
    },

    /** 직접 생성 (날짜만 있으면 DATE_ONLY, 시작/종료 시각이 있으면 TIME_FIXED) */
    create: async (payload) => {
        const data = await request('/execution-items', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        return toFrontendExecutionItem(data);
    },

    /** 완료. version은 현재 알고 있는 낙관적 락 값 */
    complete: async (executionItemId, version, extra = {}) => {
        const data = await request(`/execution-items/${executionItemId}/complete`, {
            method: 'POST',
            body: JSON.stringify({ version, ...extra }),
        });
        return toFrontendExecutionItem(data);
    },

    /** 재열기 (완료 취소) */
    reopen: async (executionItemId, version, reason = null) => {
        const data = await request(`/execution-items/${executionItemId}/reopen`, {
            method: 'POST',
            body: JSON.stringify({ version, reason }),
        });
        return toFrontendExecutionItem(data);
    },

    /**
     * 이동 = "언제 할지" 변경. 다른 날짜로 옮기는 것과, 같은 날 안에서 시각만 뒤로 미는 것
     * ("오늘 뒤로")이 모두 이 액션이고 둘 다 MOVED 이벤트로 남는다.
     *
     * options.startTime/endTime('HH:mm')을 주면 그 시각으로 다시 배치한다(시각이 정해진
     * 항목에만 쓸 수 있다). 주지 않으면 예전처럼 날짜만 옮긴다.
     */
    move: async (executionItemId, toDate, version, options = {}) => {
        const { reason = null, startTime = null, endTime = null } = options;
        const data = await request(`/execution-items/${executionItemId}/move`, {
            method: 'POST',
            body: JSON.stringify({ toDate, version, reason, startTime, endTime }),
        });
        const item = toFrontendExecutionItem(data);
        // (2026-12-08) 새 자리가 계획 때 건 관계를 어기면 서버가 안내를 붙인다(막지 않는다, 설계 23번).
        // 이번 응답에만 있는 값이라 화면 상태에 넣을 때는 lib/relations.js의 withoutRelationIssues로 뗀다.
        const relationIssues = Array.isArray(data?.relationIssues) ? data.relationIssues : [];
        return relationIssues.length > 0 ? { ...item, relationIssues } : item;
    },

    /** 작게 줄이기 */
    reduce: async (executionItemId, payload) => {
        const data = await request(`/execution-items/${executionItemId}/reduce`, {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        return toFrontendExecutionItem(data);
    },

    /**
     * 일부 수행 기록. keepOpen=true면 오늘 안에 이어서 할 수 있게 PLANNED로 남고,
     * false면 보류로 내려간다. 어느 쪽이든 실제로 한 만큼은 결과로 남는다.
     */
    partial: async (executionItemId, payload) => {
        const data = await request(`/execution-items/${executionItemId}/partial`, {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        return toFrontendExecutionItem(data);
    },

    /** 보류 */
    hold: async (executionItemId, version, reason = null) => {
        const data = await request(`/execution-items/${executionItemId}/hold`, {
            method: 'POST',
            body: JSON.stringify({ version, reason }),
        });
        return toFrontendExecutionItem(data);
    },

    /** 보류 해제(다시 시작). HOLD -> PLANNED로 되돌리고 RESUMED 이벤트를 남긴다 */
    resume: async (executionItemId, version, reason = null) => {
        const data = await request(`/execution-items/${executionItemId}/resume`, {
            method: 'POST',
            body: JSON.stringify({ version, reason }),
        });
        return toFrontendExecutionItem(data);
    },

    /** 삭제 (soft delete) */
    delete: (executionItemId, version) => {
        const params = new URLSearchParams({ version });
        return request(`/execution-items/${executionItemId}?${params.toString()}`, {
            method: 'DELETE',
        });
    },

    /**
     * 삭제 되돌리기. 지운 항목은 행이 그대로 남아 있어 플래그만 되돌리면 된다.
     *
     * version은 삭제가 올려준 값이다 — 서버의 모든 *WithVersion 갱신이 version을 정확히
     * 1 올리므로 호출부가 `삭제 직전 version + 1`을 넘긴다. 그 사이 항목이 다른 경로로
     * 또 바뀌었다면 409가 나고, 그때 사용자가 할 일은 화면을 다시 읽는 것뿐이다.
     */
    restore: (executionItemId, version) => {
        const params = new URLSearchParams({ version });
        return request(`/execution-items/${executionItemId}/restore?${params.toString()}`, {
            method: 'POST',
        });
    },
};

/**
 * AI 제안(Proposal) 조회·적용 API. 생성은 여기 없다 — conversationAPI.sendMessage의
 * 대화 흐름에서 사용자가 요청했거나 OFFER에 동의했을 때만 서버가 만든다.
 */
export const proposalAPI = {
    /** 제안 조회 (새로고침 후 PROPOSED 카드 복원용) */
    get: (proposalId) => {
        return request(`/ai/proposals/${proposalId}`);
    },

    /**
     * 이 제안을 버린다. 화면에서 지우는 것만으로는 부족하다 — 열린 초안이 있는지는 서버가 들고 있어서,
     * 대화를 다시 열면 되살아난다. 이미 버렸으면 그대로 204, 이미 적용했으면 409다.
     */
    dismiss: (proposalId) => {
        return request(`/ai/proposals/${proposalId}/dismiss`, { method: 'POST' });
    },

    /** 편집/제외 항목을 담아 전체 적용. editedItems/excludedItemIds에 없는 항목은 원본 그대로 적용된다 */
    apply: (proposalId, editedItems = [], excludedItemIds = []) => {
        return request(`/ai/proposals/${proposalId}/apply`, {
            method: 'POST',
            body: JSON.stringify({ editedItems, excludedItemIds }),
        });
    },
};

/**
 * 7일 범위 일정 후보 배치 미리보기 API. 이 두 호출 모두 OpenAI를 호출하지 않는다 —
 * 서버가 Timefold만 다시 돌린다. 가용시간 예외를 고치거나 항목을 수정한 뒤 "다시 배치"를
 * 누를 때마다 recompute를 부른다.
 */
export const schedulePreviewAPI = {
    /** 새로고침 후 복원용. 아직 한 번도 계산하지 않았으면 null(204) */
    get: (proposalId) => {
        return request(`/ai/proposals/${proposalId}/schedule-preview`);
    },

    /**
     * 재계산. payload: { horizonStart, horizonEnd, availabilityOverrides, items }
     * horizonStart/horizonEnd를 생략하면 서버가 오늘부터 최대 7일로 계산한다.
     */
    recompute: (proposalId, payload = {}) => {
        return request(`/ai/proposals/${proposalId}/schedule-preview`, {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },
};

/**
 * AI 상담 대화 API. 자유 대화 -> (필요하면) 계획 초안 제안 -> 사용자 요청/동의 시에만
 * Proposal 생성까지, 대화 하나의 흐름으로 이어진다.
 */
export const conversationAPI = {
    /**
     * 대화 시작. scope를 생략하면 서버가 TODAY로 시작한다.
     * courseId를 주면 그 프로젝트에 묶인 대화가 되고, 서버가 그 프로젝트의 자료·학습 상태·
     * 관련 실행을 컨텍스트로 함께 싣는다.
     */
    create: (scope = 'TODAY', courseId = null) => {
        return request('/ai/conversations', {
            method: 'POST',
            body: JSON.stringify({ scope, courseId }),
        });
    },

    /**
     * 내 대화 목록. 마지막 메시지 시각 내림차순, 첫 메시지를 아직 안 보낸 빈 대화는 제외됨.
     * courseId를 주면 그 프로젝트 대화만, 주지 않으면 프로젝트에 속하지 않은 대화만 돌아온다.
     * scope(TODAY/EXECUTION/MIXED/PLAN)를 주면 그 화면에서 만든 대화만 돌아온다 — 오늘·일정·
     * 전체 탭은 전부 courseId가 없어서, 이 값 없이는 다른 탭의 최근 대화를 이어가게 된다.
     */
    list: (courseId = null, scope = null) => {
        const params = new URLSearchParams();
        if (courseId != null) params.set('courseId', courseId);
        if (scope) params.set('scope', scope);
        const query = params.toString();
        return request(`/ai/conversations${query ? `?${query}` : ''}`);
    },

    /** 새로고침 후 대화 이력 복원 */
    getMessages: (conversationId) => {
        return request(`/ai/conversations/${conversationId}/messages`);
    },

    /**
     * 메시지 한 턴을 스트리밍으로 보낸다.
     * payload: { message, requestedAction, sourceMessageId, idempotencyKey }
     * onEvent(eventName, data)가 message.started/message.delta/offer.ready/proposal.ready/
     * message.completed/message.error 각각에 대해 호출된다.
     */
    sendMessage: (conversationId, payload, { onEvent, signal } = {}) => {
        return streamRequest(`/ai/conversations/${conversationId}/messages`, payload, { onEvent, signal });
    },

    /** 아직 승인/거절하지 않은 Context 변경 후보. 대화 재진입(새로고침 포함) 시 카드 복원용 */
    getContextSuggestions: (conversationId) => {
        return request(`/ai/conversations/${conversationId}/context-suggestions`);
    },

    /** 아직 승인/거절하지 않은 일정 후보(약속·반복 일정). 새로고침 후 카드 복원용. */
    getScheduleSuggestions: (conversationId) => {
        return request(`/ai/conversations/${conversationId}/schedule-suggestions`);
    },

    /**
     * 대화 삭제. 목록에서 사라지지만 서버는 status를 ARCHIVED로 내리는 soft delete다 —
     * 이미 나눈 메시지·제안·승인된 장기 컨텍스트를 함께 지우지 않는다.
     */
    delete: (conversationId) => {
        return request(`/ai/conversations/${conversationId}`, { method: 'DELETE' });
    },
};

/**
 * 사용자 장기 컨텍스트 조회 전용. 실제 반영은 여기 없다 — contextSuggestionAPI.apply를
 * 통해서만 일어난다.
 */
export const contextAPI = {
    /** ACTIVE/STALE 장기 컨텍스트 목록 */
    list: () => {
        return request('/contexts');
    },
};

/**
 * 장기 컨텍스트 변경 후보(AI가 만든 ADD/SUPERSEDE/MARK_STALE/ARCHIVE/CONFIRM 후보) 승인/거절.
 * 생성은 여기 없다 — conversationAPI.sendMessage 흐름에서 SSE(context.suggestions.ready)로
 * 도착하거나, conversationAPI.getContextSuggestions로 복원된다.
 */
/**
 * AI 일정 후보(약속·반복 일정)의 적용·거절.
 *
 * 생성은 여기 없다 — 대화 흐름에서 SSE(schedule.suggestions.ready)로 도착하거나
 * conversationAPI.getScheduleSuggestions로 복원된다.
 *
 * apply에 editedPayload를 실으면 사용자가 카드에서 고친 값으로 만들어진다. 없으면
 * 서버에 저장된 원본 후보를 그대로 쓴다.
 */
/**
 * 상담이 제안한 변경 묶음(적용 전). 적용 요청은 기대 리비전·선택·멱등 키를 보낸다 — 같은 키로 다시 보내면 저장된 결과가 온다.
 */
export const changeBundleAPI = {
    get: (bundleId) => request(`/ai/change-bundles/${bundleId}`),
    byConversation: (conversationId) => request(`/ai/conversations/${conversationId}/change-bundles`),
    select: (bundleId, expectedRevision, selectedItemIds) => request(`/ai/change-bundles/${bundleId}/selection`, {
        method: 'PUT',
        body: JSON.stringify({ expectedRevision, selectedItemIds }),
    }),
    refresh: (bundleId, expectedRevision) => request(`/ai/change-bundles/${bundleId}/refresh`, {
        method: 'POST',
        body: JSON.stringify({ expectedRevision }),
    }),
    apply: (bundleId, expectedRevision, selectedItemIds, idempotencyKey) => request(`/ai/change-bundles/${bundleId}/apply`, {
        method: 'POST',
        body: JSON.stringify({ expectedRevision, selectedItemIds, idempotencyKey }),
    }),
    dismiss: (bundleId) => request(`/ai/change-bundles/${bundleId}/dismiss`, { method: 'POST' }),
};

export const scheduleSuggestionAPI = {
    apply: (suggestionId, editedPayload = null) => {
        return request(`/ai/schedule-suggestions/${suggestionId}/apply`, {
            method: 'POST',
            body: JSON.stringify({ editedPayload }),
        });
    },

    dismiss: (suggestionId) => {
        return request(`/ai/schedule-suggestions/${suggestionId}/dismiss`, { method: 'POST' });
    },

    /**
     * 여러 후보를 한 번에 적용한다. 전부 되거나 전부 안 된다 — 서버가 한 트랜잭션으로 묶는다.
     *
     * editedPayload를 받지 않는다. 일괄 적용은 고치지 않고 그대로 받아들이는 동작이고,
     * 고칠 것이 있으면 그 한 건만 apply로 보낸다.
     */
    applyBatch: (suggestionIds) => {
        return request('/ai/schedule-suggestions/apply-batch', {
            method: 'POST',
            body: JSON.stringify({ suggestionIds }),
        });
    },
};

/**
 * 근무표 같은 일정표 이미지에서 일정을 가져온다.
 *
 * 두 단계다. extract는 이미지를 읽어 해석 결과만 돌려주고 아무것도 저장하지 않는다.
 * confirm이 사용자가 고른 행으로 후보를 만든다. 그 사이의 상태는 서버가 아니라 화면이
 * 들고 있는다 — 그래서 confirm에 표 원문(raw)을 그대로 되돌려준다.
 *
 * ★ confirm에 셀 해석 결과를 보내지 않는다. 서버가 raw만 받아 처음부터 다시 파싱한다.
 * 화면이 계산한 시간을 보내면, 화면 코드가 바뀔 때 달력에 들어가는 값이 조용히 달라진다.
 */
export const scheduleImportAPI = {
    /** 이미지 한 장을 표로 읽는다. 모델 호출이라 십수 초 걸린다. */
    extract: (conversationId, file) => {
        const formData = new FormData();
        formData.append('image', file);
        return requestMultipart(`/ai/conversations/${conversationId}/schedule-image/extract`, formData);
    },

    /**
     * @param body {{ idempotencyKey, raw, rowIndex, periodStartDate, title, legendOverrides }}
     *        legendOverrides는 범례에 없던 코드에 사용자가 알려준 시간이다({ "A": "10~15" }).
     */
    confirm: (conversationId, body) => {
        return request(`/ai/conversations/${conversationId}/schedule-image/confirm`, {
            method: 'POST',
            body: JSON.stringify(body),
        });
    },
};

/**
 * 상담 교재 사진. 한 장씩 올린다(장마다 uploadKey — 응답을 잃으면 같은 키로 결과를 다시 받는다).
 * 원본 사진은 30일 뒤 지워지고 읽은 글은 남는다.
 */
export const consultPhotoAPI = {
    /** 사진 한 장을 올려 글자를 읽는다. 모델 호출이라 십여 초 걸린다. */
    upload: (conversationId, file, uploadKey) => {
        const formData = new FormData();
        formData.append('image', file);
        formData.append('uploadKey', uploadKey);
        return requestMultipart(`/ai/conversations/${conversationId}/photos`, formData);
    },
    /** 같은 키의 결과(처리 중이면 409). */
    result: (conversationId, uploadKey) => {
        return request(`/ai/conversations/${conversationId}/photos?uploadKey=${encodeURIComponent(uploadKey)}`);
    },
    /** 이 대화에 올린 사진들(기록 복원). */
    list: (conversationId) => {
        return request(`/ai/conversations/${conversationId}/photos`);
    },
    /** 단원 확인·변경. topicId가 null이면 연결을 푼다. */
    setTopic: (photoId, topicId) => {
        return request(`/materials/${photoId}/photo-topic`, {
            method: 'PUT',
            body: JSON.stringify({ topicId }),
        });
    },
    /** 원본 사진만 지운다(읽은 글·단원 연결은 남는다). */
    deleteOriginal: (photoId) => {
        return request(`/materials/${photoId}/original`, { method: 'DELETE' });
    },
};

export const contextSuggestionAPI = {
    apply: (suggestionId) => {
        return request(`/ai/context-suggestions/${suggestionId}/apply`, { method: 'POST' });
    },
    dismiss: (suggestionId) => {
        return request(`/ai/context-suggestions/${suggestionId}/dismiss`, { method: 'POST' });
    },
};

/**
 * 프로젝트 API. 사용자가 AI와 계속 다루고 싶은 하나의 주제/맥락 단위다 —
 * 자료·대화·학습 상태·관련 실행이 전부 여기에 딸린다.
 *
 * 생성에는 제목만 있으면 된다. 자료가 없는 프로젝트도 완전히 사용 가능한 공간이다.
 */
export const courseAPI = {
    /**
     * 내 프로젝트 목록. 카드 요약(자료 수/학습 구조/진행 중 주제)까지 한 번에 온다.
     * status를 주지 않으면 ACTIVE만 온다 — 보관함은 같은 경로에 'ARCHIVED'로 읽는다.
     */
    list: (status = null) => {
        return request(status ? `/courses?status=${status}` : '/courses');
    },

    /** 프로젝트 상세 */
    get: (courseId) => {
        return request(`/courses/${courseId}`);
    },

    /** 프로젝트 생성. payload: { title, groupLabel? } */
    create: (payload) => {
        return request('/courses', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    /** 제목/분류 수정. payload: { title?, groupLabel? } */
    update: (courseId, payload) => {
        return request(`/courses/${courseId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
        });
    },

    /**
     * 보관. 목록에서 사라지지만 지우는 것이 아니라 status를 ARCHIVED로 내린다 —
     * 자료 연결·대화·실행 기록이 이 프로젝트를 참조하고 있어 행을 지우면 그 관계가 끊어진다.
     * 사용자에게도 "보관"으로 보이고, 보관함에서 restore로 다시 꺼낼 수 있다.
     */
    archive: (courseId) => {
        return request(`/courses/${courseId}`, { method: 'DELETE' });
    },

    /**
     * 보관 해제. 별도의 복구 절차가 없다 — 자료 연결(material_links)은 애초에 지우지 않고
     * 조회에서만 숨겨져 있었으므로 ACTIVE로 되돌리면 저절로 다시 보인다.
     */
    restore: (courseId) => {
        return request(`/courses/${courseId}/restore`, { method: 'POST' });
    },
};

/**
 * 학습 topic이 아닌 과목 정보/평가 정보(course_notes) 조회 API. Material Agent 분석의 apply()를
 * 통해서만 생성된다 — 여기서는 조회만 한다.
 */
export const courseNoteAPI = {
    list: (courseId) => {
        return request(`/courses/${courseId}/notes`);
    },
};

/**
 * 압축 파일(ZIP) 가져오기 API.
 *
 * 압축은 자료가 되지 않는다. 올리면 서버가 안을 훑어 목록을 주고, 사용자가 고른 파일만 각각
 * 독립된 자료가 된다. 확정 뒤의 실제 생성은 서버가 뒤에서 하므로 화면을 닫아도 계속되고,
 * 다시 들어오면 list/get으로 상태를 되찾는다.
 */
export const zipImportAPI = {
    /** zip 올리기 → 내부 목록. courseId를 주면 만들어질 자료가 그 프로젝트에 연결된다. */
    create: (file, courseId, materialType) => {
        const formData = new FormData();
        formData.append('file', file);
        if (courseId != null) formData.append('courseId', String(courseId));
        if (materialType) formData.append('materialType', materialType);
        return requestMultipart('/materials/zip-imports', formData);
    },

    /** 최근 가져오기(새로고침·재접속 복구용) */
    listRecent: () => {
        return request('/materials/zip-imports');
    },

    get: (importId) => {
        return request(`/materials/zip-imports/${importId}`);
    },

    /** 고른 항목을 확정. 여러 번 눌러도 같은 결과다(서버가 이미 대기열·완료인 항목을 건너뛴다). */
    confirm: (importId, entryIds) => {
        return request(`/materials/zip-imports/${importId}/confirm`, {
            method: 'POST',
            body: JSON.stringify({ entryIds }),
        });
    },

    /** 실패한 항목 하나만 다시 */
    retryEntry: (importId, entryId) => {
        return request(`/materials/zip-imports/${importId}/entries/${entryId}/retry`, { method: 'POST' });
    },

    /** 아직 시작하지 않은 것만 취소. 이미 만들어진 자료는 남는다 */
    cancel: (importId) => {
        return request(`/materials/zip-imports/${importId}`, { method: 'DELETE' });
    },
};

/**
 * 학습 자료 업로드/조회 API. 업로드 직후 텍스트 추출까지 동기로 끝나고 extractionStatus로
 * 결과(SUCCESS/FAILED_NO_TEXT/FAILED)를 알려준다 — 별도 폴링이 필요 없다.
 */
export const materialAPI = {
    /**
     * 자료 업로드 + 이 프로젝트에 연결까지 한 번에. materialType은 자료의 종류가 아니라
     * 이 프로젝트에서 맡는 역할이고, 만들어지는 material_links 행에 붙는다.
     * SYLLABUS|TEXTBOOK_TOC|PROFESSOR_SLIDE|OTHER
     */
    upload: (courseId, materialType, file, batchItemId = null) => {
        const formData = new FormData();
        formData.append('materialType', materialType);
        formData.append('file', file);
        const batch = batchItemId == null ? '' : `&batchItemId=${batchItemId}`;
        return requestMultipart(
            `/courses/${courseId}/materials?materialType=${materialType}${batch}`, formData);
    },

    /** 과목의 업로드 자료 목록 */
    listByCourse: (courseId) => {
        return request(`/courses/${courseId}/materials`);
    },
};

/**
 * 전역 자료함 API. 자료는 프로젝트가 아니라 사용자가 소유한다 — 하나의 자료를 여러
 * 프로젝트에서 참조할 수 있다.
 *
 * materialType은 업로드가 아니라 연결 시점에 정해진다("이 프로젝트가 이 자료를 무엇으로
 * 쓰는가"). 어떤 프로젝트에도 연결되지 않은 자료는 타입이 없는 것이 정상 상태다.
 */
export const materialStoreAPI = {
    /** 내 전체 자료. 각 항목의 links에 연결된 프로젝트가 함께 온다 */
    list: () => {
        return request('/materials');
    },

    /**
     * 프로젝트 없이 업로드. materialType을 보내지 않는다.
     *
     * batchItemId를 주면 그 묶음 자리에 결과가 적힌다 — 진행 상태의 원본이 서버에 생겨
     * 탭을 닫았다 돌아와도 어디까지 됐는지 복원된다.
     */
    upload: (file, batchItemId = null) => {
        const formData = new FormData();
        formData.append('file', file);
        const query = batchItemId == null ? '' : `?batchItemId=${batchItemId}`;
        return requestMultipart(`/materials${query}`, formData);
    },

    /** 단건 + 연결 목록 + 분석 이력 */
    get: (materialId) => {
        return request(`/materials/${materialId}`);
    },

    /**
     * 저장된 원본으로 본문만 다시 읽는다. 분석 재시도와 다른 일이다 — 저쪽은 이미 읽은 원문을
     * 모델에게 다시 보내고, 이쪽은 아직 못 읽은 원문을 다시 읽는다. 이미 읽은 자료면 409다.
     */
    retryExtraction: (materialId) => {
        return request(`/materials/${materialId}/extraction/retry`, { method: 'POST' });
    },

    /** 원본 파일 본문. Blob으로 온다 — 여는 것은 openMaterialFile()이 한다. */
    file: (materialId) => {
        return requestBlob(`/materials/${materialId}/file`);
    },

    /**
     * 자료 삭제. 원본 파일까지 지운다 — 연결 해제와는 다른 액션이다.
     * 이미 적용한 학습 내용과 프로젝트 상태는 그대로 남는다.
     */
    delete: (materialId) => {
        return request(`/materials/${materialId}`, { method: 'DELETE' });
    },

    /**
     * 미연결 자료를 어느 프로젝트에 넣을지 제안받는다. 아무것도 저장하지 않는다.
     *
     * materialIds를 비워 보내면 미연결 자료 전체가 대상이다. 값을 주는 경로는 둘 —
     * 방금 올린 배치, 그리고 직전 응답의 remainingMaterialIds(`남은 N개 보기`).
     *
     * 모델 호출 실패는 200 + status='UNAVAILABLE'로 온다. 던지는 것은 사용량 한도 초과처럼
     * 다시 눌러도 결과가 같은 실패뿐이다.
     *
     * trigger는 이 호출이 어느 경로에서 왔는지를 서버 로그에 남기기 위한 것이다. 동작을
     * 바꾸지 않는다 — 서버가 이걸로 카드를 띄울지 판정하지도 않는다. 자동 호출이
     * selectable=0으로 끝났는지를 로그만으로 세려면 서버가 경로를 알아야 한다.
     */
    proposeLinks: (materialIds, trigger) => {
        return request('/materials/link-proposal', {
            method: 'POST',
            body: JSON.stringify({ materialIds: materialIds ?? [], trigger }),
        });
    },

    /**
     * 승인한 묶음을 적용한다. 서버가 단일 트랜잭션으로 처리하므로 부분 적용이 없다 —
     * 제안 응답을 그대로 돌려보내지 않고 사용자가 실제로 고친 값만 보낸다.
     */
    applyLinkProposal: (groups) => {
        return request('/materials/link-proposal/apply', {
            method: 'POST',
            body: JSON.stringify({ groups }),
        });
    },

    /** 프로젝트에 연결. payload: { courseId, materialType } */
    addLink: (materialId, courseId, materialType) => {
        return request(`/materials/${materialId}/links`, {
            method: 'POST',
            body: JSON.stringify({ courseId, materialType }),
        });
    },

    /**
     * 그 프로젝트에서 이 자료가 맡는 역할만 바꾼다. payload: { materialType }
     *
     * 연결 해제 후 재연결이 유일한 우회로가 되지 않게 하는 경로다. 보관된 프로젝트의
     * 링크는 신규 연결과 같은 이유로 막힌다(409).
     */
    updateLinkType: (materialId, courseId, materialType) => {
        return request(`/materials/${materialId}/links/${courseId}`, {
            method: 'PATCH',
            body: JSON.stringify({ materialType }),
        });
    },

    /** 연결만 끊는다. 자료도 다른 프로젝트 연결도 그대로 남는다 */
    removeLink: (materialId, courseId) => {
        return request(`/materials/${materialId}/links/${courseId}`, { method: 'DELETE' });
    },
};

/**
 * Material Agent 분석 draft/review/apply API. draft 상태는 course_topics에 전혀 영향을
 * 주지 않는다 — apply()를 호출해야만 확정된다.
 */
export const materialAnalysisAPI = {
    /** 분석 실행 (draft 생성) */
    analyze: (courseId, materialId) => {
        return request(`/courses/${courseId}/materials/${materialId}/analyses`, { method: 'POST' });
    },

    /**
     * 이 프로젝트 맥락의 분석 이력만. 같은 자료가 다른 프로젝트에도 걸려 있어도 그쪽 해석은
     * 오지 않는다 — 전체 이력은 전역 자료 상세(materialStoreAPI.get)가 맡는다.
     * 연결되지 않은 자료면 빈 배열이 아니라 404 MATERIAL_NOT_LINKED_TO_COURSE다.
     */
    listByMaterial: (courseId, materialId) => {
        return request(`/courses/${courseId}/materials/${materialId}/analyses`);
    },

    /** 분석 단건 조회 */
    get: (analysisId) => {
        return request(`/material-analyses/${analysisId}`);
    },

    /** 사용자가 검토 중 수정한 내용 저장. payload: { payload: MaterialAnalysisPayload } */
    edit: (analysisId, payload) => {
        return request(`/material-analyses/${analysisId}`, {
            method: 'PUT',
            body: JSON.stringify({ payload }),
        });
    },

    /** 확정 반영 — course_topics 생성, courses 교재 필드 갱신 */
    apply: (analysisId) => {
        return request(`/material-analyses/${analysisId}/apply`, { method: 'POST' });
    },

    /** 폐기 */
    dismiss: (analysisId) => {
        return request(`/material-analyses/${analysisId}/dismiss`, { method: 'POST' });
    },
};

/**
 * 확정된 topic 트리 + 진행 상태 API. topic 자체는 Material Agent apply()를 통해서만
 * 생성된다 — 여기서는 조회와 진행 상태 변경만 한다.
 */
export const topicAPI = {
    /** 과목의 topic 트리 (진행 상태 포함, 계층 구조 그대로) */
    getTree: (courseId) => {
        return request(`/courses/${courseId}/topics`);
    },

    /**
     * 사용자가 학습 화면에서 직접 진행 상태를 바꾸는 액션.
     * status: NOT_STARTED|IN_PROGRESS|LEARNED
     */
    updateProgress: (topicId, status) => {
        return request(`/topics/${topicId}/progress`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
        });
    },

    /**
     * 사용자가 직접 남기는 익숙함 표식. KNOWN(이미 알아요) / DEFER(나중에) / null(해제).
     *
     * 진행 상태와 다른 축이라 경로가 다르다 — progress는 "이 앱에서 학습했는가"이고
     * 이쪽은 "이미 알고 있는가"다. 앱을 쓰기 전부터 알던 내용은 progress로 표현할 수 없다.
     */
    updateUserMark: (topicId, mark) => {
        return request(`/topics/${topicId}/user-mark`, {
            method: 'PATCH',
            body: JSON.stringify({ mark }),
        });
    },
};

/**
 * Learning Agent 개인과외 대화 API. conversationAPI(Today 상담)와 같은 SSE 패턴이 아니라
 * 동기 요청/응답이다 — 학습 상담은 잦고 짧은 호출이라 스트리밍 없이도 충분하다.
 */
export const learningConversationAPI = {
    /** 새 대화 시작 */
    create: () => {
        return request('/learning/conversations', { method: 'POST' });
    },

    /** 대화 이력 */
    getMessages: (conversationId) => {
        return request(`/learning/conversations/${conversationId}/messages`);
    },

    /** 질문 전송. payload: { topicId, message } */
    sendMessage: (conversationId, topicId, message) => {
        return request(`/learning/conversations/${conversationId}/messages`, {
            method: 'POST',
            body: JSON.stringify({ topicId, message }),
        });
    },
};

/**
 * Learning Agent 다음 학습 추천 API. WHAT(무엇을 공부할지)만 결정한다 — 시간 배치는
 * planningAPI로 넘긴다.
 */
export const learningRecommendationAPI = {
    /** 다음 학습 추천 받기 */
    recommend: (courseId) => {
        return request(`/courses/${courseId}/learning/recommendation`, { method: 'POST' });
    },

    /** 추천 단건 조회 */
    get: (recommendationId) => {
        return request(`/learning/recommendations/${recommendationId}`);
    },
};

/**
 * Planning Agent API. 계획 초안은 기존 proposalAPI/schedulePreviewAPI가 다루는
 * ai_proposals/스케줄 미리보기를 그대로 재사용한다 — 여기 draft 응답의 proposal.proposalId로
 * 그 두 API를 계속 쓰면 된다(재배치, 검토 등). apply만 이 API로 한다 — 실행 조각에 학습
 * topic을 연결하는 처리가 얹혀 있기 때문이다.
 */
export const planningAPI = {
    /** 계획 초안 생성. instruction(자연어, 선택): 예) "이번 주에 공부하게 계획해줘" */
    createDraft: (recommendationId, instruction = null) => {
        return request(`/learning/recommendations/${recommendationId}/planning-draft`, {
            method: 'POST',
            body: JSON.stringify({ instruction }),
        });
    },

    /** 계획 확정 적용. proposalAPI.apply와 같은 payload(editedItems/excludedItemIds) */
    apply: (proposalId, editedItems = [], excludedItemIds = []) => {
        return request(`/planning/proposals/${proposalId}/apply`, {
            method: 'POST',
            body: JSON.stringify({ editedItems, excludedItemIds }),
        });
    },
};

/** "다음 추천 + 바로 계획까지" 복합 요청 전용 편의 API. */
export const orchestrationAPI = {
    recommendAndPlan: (courseId, planningInstruction = null) => {
        return request(`/courses/${courseId}/learning/recommend-and-plan`, {
            method: 'POST',
            body: JSON.stringify({ planningInstruction }),
        });
    },
};

/**
 * 기간 계획 API.
 *
 * 초안은 아무것도 저장하지 않는다 — 확정해야 execution_items와 plan_versions가 생긴다.
 * 확정 요청은 기간·강도·목표를 보내지 않는다: 서버가 초안 시점의 값을 갖고 있고,
 * 다시 보내면 초안과 다른 값으로 확정될 수 있다.
 */
/**
 * 관계 말풍선의 두 버튼(설계 23번 3단계). 사람이 옮긴 자리가 관계("자료구조 시험 전")를 어기면 일정 탭이 블록 아래 말풍선을 띄운다.
 *  - alternatives(id): 관계를 지키는 다른 자리 하나. 서버가 빈 곳을 먼저 세고, 없으면 AI를 부르지 않고 바로 NO_ROOM.
 *    있으면 AI가 하나를 고르고 서버가 확인해 문장을 만든다(SUGGESTED). 몇 초 걸린다. DB는 바꾸지 않는다 —
 *    [옮기기]는 executionItemAPI.move로 한다.
 *    답: { status: SUGGESTED|NO_ROOM|FINE|NONE|FAILED|UNSUPPORTED, slot: {date,startTime,endTime}, sentence, original, message, issues }
 *  - acknowledge(id, keys): [그대로 두기]. 말풍선이 보여 준 어긋남의 key("관계id@경계")만 적는다. 그 사이 경계가 바뀐 key는
 *    적지 않는다 — 답의 acknowledged가 보낸 것보다 적으면 화면은 일정을 다시 읽는다.
 */
export const relationAPI = {
    async alternatives(executionItemId) {
        return request(`/execution-items/${executionItemId}/relation-alternatives`, { method: 'POST' });
    },

    async acknowledge(executionItemId, keys) {
        const data = await request(`/execution-items/${executionItemId}/relation-acknowledgements`, {
            method: 'POST',
            body: JSON.stringify({ keys }),
        });
        return Array.isArray(data?.acknowledged) ? data.acknowledged : [];
    },
};

/**
 * 일회성 약속(친구 약속·병원·면접). 반복이면 routineAPI다.
 *
 * 수행 대상이 아니라 complete/partial 같은 것이 없다 — 이 API가 하는 일은 "그 시간은 못
 * 쓴다"는 사실의 CRUD뿐이다. sourceType을 보내지 않는 것도 의도다: 서버가 정한다.
 */
export const commitmentAPI = {
    /** from/to는 'YYYY-MM-DD'. 구간이 그 범위와 겹치는 것을 전부 돌려준다(시작일 기준이 아니다). */
    async list(from, to) {
        const params = new URLSearchParams({ from, to });
        return request(`/commitments?${params.toString()}`);
    },

    async create(payload) {
        return request('/commitments', { method: 'POST', body: JSON.stringify(payload) });
    },

    /** 전체 교체다. 비운 장소는 비운 것으로 저장된다. */
    async update(commitmentId, payload) {
        return request(`/commitments/${commitmentId}`, {
            method: 'PUT', body: JSON.stringify(payload),
        });
    },

    async remove(commitmentId, version) {
        const params = new URLSearchParams({ version });
        return request(`/commitments/${commitmentId}?${params.toString()}`, { method: 'DELETE' });
    },
};

/**
 * 반복 일정(수업·알바·운동). 발생분은 서버에 행이 없고, occurrences가 규칙에서 계산해
 * 돌려주는 값이다 — 그래서 이 응답이 주간 시간표에 그릴 유일한 출처다.
 */
export const routineAPI = {
    async list() {
        return request('/routines');
    },

    /** from/to는 'YYYY-MM-DD'. 양끝을 포함한다. */
    async occurrences(from, to) {
        const params = new URLSearchParams({ from, to });
        return request(`/routines/occurrences?${params.toString()}`);
    },

    async create(payload) {
        return request('/routines', { method: 'POST', body: JSON.stringify(payload) });
    },

    /** 전체 교체다. 폼이 들고 있는 값을 전부 보낸다 — 비운 칸은 비운 것으로 저장된다. */
    async update(routineId, payload) {
        return request(`/routines/${routineId}`, { method: 'PUT', body: JSON.stringify(payload) });
    },

    async remove(routineId) {
        return request(`/routines/${routineId}`, { method: 'DELETE' });
    },

    async addException(routineId, payload) {
        return request(`/routines/${routineId}/exceptions`, {
            method: 'POST', body: JSON.stringify(payload),
        });
    },

    async updateException(routineId, routineExceptionId, payload) {
        return request(`/routines/${routineId}/exceptions/${routineExceptionId}`, {
            method: 'PUT', body: JSON.stringify(payload),
        });
    },

    async removeException(routineId, routineExceptionId) {
        return request(`/routines/${routineId}/exceptions/${routineExceptionId}`, { method: 'DELETE' });
    },
};

export const planAPI = {
    /**
     * 계획 기간의 고정 일정(반복 일정 발생분 + 약속). 앞 일정 기준 표현(lib/precededBy.js)의 재료다.
     * 일정 화면이 쓰는 두 조회를 그대로 묶을 뿐 새 서버 API가 아니다. [{ title, startAt, endAt, kind }]
     */
    fixedSchedule: async (from, to) => {
        const params = new URLSearchParams({ from, to });
        const [occurrences, commitments] = await Promise.all([
            request(`/routines/occurrences?${params.toString()}`),
            request(`/commitments?${params.toString()}`),
        ]);
        return [
            ...(occurrences ?? []).map((o) => ({ title: o.title, startAt: o.startAt, endAt: o.endAt, kind: 'ROUTINE' })),
            ...(commitments ?? []).map((c) => ({ title: c.title, startAt: c.startAt, endAt: c.endAt, kind: 'COMMITMENT' })),
        ];
    },

    /**
     * 자리 기록 — 이 과목을 이 시각의 자리에 놓으면 지난 4주 같은 자리(요일·시간대)에서는 실제로 얼마나 했나.
     * 분량 3층(사실 → 제안 → 관점)의 근거다. 읽기만 하고, 자리 여러 개를 한 번에 묻느라 POST다.
     * slots: [{ key, courseId, startAt('YYYY-MM-DDTHH:mm:ss'), plannedMinutes }]
     */
    slotHistory: (slots) => request('/execution-items/slot-history', {
        method: 'POST',
        body: JSON.stringify({ slots }),
    }),

    /** 초안 생성. intensity를 생략하면 서버가 직전 계획에서 승계한다. */
    createDraft: ({
        startDate, endDate, intensity = null, title = null, instruction = null, courseIds = null,
        familiarityAnswer = null, familiarityTopicIds = null, excludeTopicIds = null, requestedMaterialIds = null,
        requestKey = null, purpose = null,
    }) => {
        return request('/plans/draft', {
            method: 'POST',
            body: JSON.stringify({
                startDate, endDate, intensity, title, instruction, courseIds,
                // 중복 클릭·재시도·늦은 응답이 초안을 두 개 만들지 않게 하는 요청 키. 진행 상태 조회의 열쇠이기도 하다.
                requestKey,
                // 되묻기에 답한 뒤의 재요청. 이 값이 없으면 서버가 같은 질문을 다시 던진다 —
                // "처음이에요"는 저장할 상태가 없어서 요청에 실어야만 사슬이 끝난다.
                familiarityAnswer, familiarityTopicIds,
                // 「이번 계획에서만 제외」. 저장되지 않는다 — 영구 표식(이미 알아요)과 다르다.
                excludeTopicIds,
                // 이번 요청에서 사용자가 지정한 자료(자료함의 [이 자료로 계획]). 연결 출처와 다른 것이다.
                requestedMaterialIds,
                // 계획 목적(선택): REVIEW·PREVIEW·EXAM·SELF_STUDY. 목적마다 범위의 근거가 다르다. 없으면 상담 합의를 본다.
                ...(purpose ? { purpose } : {}),
            }),
        });
    },

    /**
     * 같은 조건으로 초안 다시 만들기(「이번만 빼기」·되돌리기·「이미 알아요」 뒤). 계획 화면·상담 초안 공통.
     * 기간·강도·범위·지시·지정 자료는 서버가 초안을 만든 요청을 쓴다. 바뀐 것만 보낸다 — 없는 필드는 유지된다.
     * 성공하면 새 초안이 오고 기존 초안은 서버에서 폐기된다. 실패하면 기존 초안은 그대로다.
     * intensity(LIGHT·NORMAL·HIGH·FOCUSED)를 주면 그 강도로 다시 짠다(일정 탭의 강도 선택). 없으면 저장된 강도 그대로다.
     */
    redraft: (proposalId, { excludeTopicIds, requestedMaterialIds, intensity, requestKey } = {}) =>
        request(`/plans/proposals/${proposalId}/redraft`, {
            method: 'POST',
            body: JSON.stringify({
                ...(excludeTopicIds !== undefined ? { excludeTopicIds } : {}),
                ...(requestedMaterialIds !== undefined ? { requestedMaterialIds } : {}),
                ...(intensity ? { intensity } : {}),
                ...(requestKey ? { requestKey } : {}),
            }),
        }),

    /**
     * 진행 중인 초안 생성의 단계(서버가 실제로 밟은 단계). 모르는 키면 known=false.
     */
    draftProgress: (requestKey) => request(`/plans/draft/progress?requestKey=${encodeURIComponent(requestKey)}`),

    /** 저장된 초안을 다시 읽는다(새로고침·탭 이동 뒤 복구). 모델을 부르지 않는다. */
    loadDraft: (proposalId) => request(`/plans/proposals/${proposalId}/draft`),

    /**
     * 「이전 초안으로」. 다시 만들기가 대체한 초안(proposalId)을 되살리고 지금 초안(replacingProposalId)을 폐기한다.
     * 응답은 loadDraft와 같은 모양이다. 대체 관계가 아니거나 이미 확정·폐기·만료됐으면 409 E409_055.
     */
    reinstate: (proposalId, replacingProposalId) =>
        request(`/plans/proposals/${proposalId}/reinstate`, {
            method: 'POST',
            body: JSON.stringify({ replacingProposalId }),
        }),

    /**
     * 검토 상태 저장(제목·항목 포함/제외·편집값·답). 실행 데이터를 바꾸지 않는다. version이 낡았으면 409 E409_022 —
     * 늦은 자동 저장이 다른 탭의 편집을 덮지 않는다.
     */
    saveReviewState: (proposalId, state) => request(`/plans/proposals/${proposalId}/review-state`, {
        method: 'PUT',
        body: JSON.stringify(state),
    }),

    /**
     * 항목의 「자세히」. GET은 있으면 돌려주고 없으면 available=false. POST는 없을 때 만든다(모델 1회).
     * 어느 쪽도 항목·시간·마감·선택을 바꾸지 않는다.
     */
    draftItemDetail: (proposalItemId) => request(`/plans/drafts/items/${proposalItemId}/detail`),
    createDraftItemDetail: (proposalItemId) =>
        request(`/plans/drafts/items/${proposalItemId}/detail`, { method: 'POST' }),
    itemDetail: (executionItemId) => request(`/plans/items/${executionItemId}/detail`),
    createItemDetail: (executionItemId) =>
        request(`/plans/items/${executionItemId}/detail`, { method: 'POST' }),
    updateItemDetailText: (detailId, userText) =>
        request(`/plans/item-details/${detailId}`, { method: 'PATCH', body: JSON.stringify({ userText }) }),
    /** 메모. 안내 단계가 아직 없어도 남긴다(서버가 그 항목의 자리를 만든다). 초안에서 남긴 메모는 적용 뒤에도 같은 자리다. */
    saveDraftItemMemo: (proposalItemId, userText) =>
        request(`/plans/drafts/items/${proposalItemId}/memo`, { method: 'PUT', body: JSON.stringify({ userText }) }),
    saveItemMemo: (executionItemId, userText) =>
        request(`/plans/items/${executionItemId}/memo`, { method: 'PUT', body: JSON.stringify({ userText }) }),
    /** 초안 항목의 시작 도움. 없으면 null(204). */
    draftStartHelp: (proposalItemId) => request(`/plans/drafts/items/${proposalItemId}/start-help`),
    requestDraftStartHelp: (proposalItemId, kind, text) =>
        request(`/plans/drafts/items/${proposalItemId}/start-help`, { method: 'POST', body: JSON.stringify({ kind, text }) }),

    /**
     * 판단은 그대로 두고 조각만 다시 만든다.
     *
     * 새 제안이 만들어지고 원본은 폐기되므로 응답의 proposalId가 바뀐다 — 호출부는 돌려받은
     * 초안으로 통째로 갈아끼운다.
     */
    regenerateItems: (proposalId) => {
        return request(`/plans/drafts/${proposalId}/items:regenerate`, { method: 'POST' });
    },

    /** addedItems: 사용자가 초안에 직접 더한 항목(직접 만들기 요청 모양). 없으면 보내지 않는다. */
    confirm: (proposalId, { editedItems = null, excludedItemIds = null, title = null, goalSummary = null, addedItems = null }) => {
        return request(`/plans/proposals/${proposalId}/confirm`, {
            method: 'POST',
            body: JSON.stringify({
                editedItems, excludedItemIds, title, goalSummary,
                ...(addedItems && addedItems.length > 0 ? { addedItems } : {}),
            }),
        });
    },

    /**
     * 그 날짜를 포함하는 계획 목록. 기간 짧은 순으로 정렬돼 오므로 첫 번째가 대표다 —
     * 화면이 재정렬하지 않는다.
     *
     * courseId를 넘기지 않으면 프로젝트 화면에 기간이 더 짧은 남의 계획이 뜬다.
     */
    findCoveringDate: (date, courseId = null) => {
        const params = new URLSearchParams({ date });
        if (courseId != null) params.append('courseId', String(courseId));
        return request(`/plans?${params.toString()}`);
    },

    get: (planVersionId) => request(`/plans/${planVersionId}`),

    /**
     * 이 계획의 현재 항목. execution-items/range로 기간만 걸러 오면 같은 기간의 다른
     * 계획 항목이 섞이므로 계획 화면은 이 경로를 쓴다.
     */
    items: async (planVersionId) => {
        const data = await request(`/plans/${planVersionId}/items`);
        return (data ?? []).map(toFrontendExecutionItem);
    },

    /**
     * 이 초안을 만들 때 AI에게 준 정보와 항목별 근거.
     *
     * 기록이 없어도 200이고 recorded=false다 — 출처가 없는 것은 오류가 아니라 사실이고,
     * 404로 만들면 화면이 "불러오지 못했어요"라고 잘못 말하게 된다.
     */
    draftProvenance: (proposalId) => request(`/plans/drafts/${proposalId}/provenance`),

    /** 적용된 실행 조각의 근거. 초안 경로와 같은 응답 모양이다. */
    itemProvenance: (executionItemId) => request(`/plans/items/${executionItemId}/provenance`),

    review: (planVersionId) => request(`/plans/${planVersionId}/review`),

    /**
     * 배치 해제. 롤링 배치를 되돌린다.
     *
     * planningStartDate/EndDate를 함께 보낸다 — 서버가 "그 계획의 기간"을 추론할 수 없다
     * (같은 날짜에 계획이 여럿 걸린다). 안 보내면 미분류로 나가 기간 조회에서 사라진다.
     */
    unschedule: (executionItemId, { planningStartDate, planningEndDate, version, reason = null }) => {
        return request(`/execution-items/${executionItemId}/unschedule`, {
            method: 'PATCH',
            body: JSON.stringify({ planningStartDate, planningEndDate, version, reason }),
        });
    },

    /** 롤링 배치. 결과는 바로 적용된다 — 시각은 unschedule로 즉시 되돌릴 수 있다. */
    place: (planVersionId, windowStart = null) => {
        return request(`/plans/${planVersionId}/place`, {
            method: 'POST',
            body: JSON.stringify({ windowStart }),
        });
    },
};


/**
 * 자료 자동 분석 상태. 서버 작업 표가 원본이라 화면을 떠났다 돌아와도 같은 값이다.
 * overview는 자료함 상단 요약 + 자료별 상태를 한 번에 준다.
 */
export const materialAnalysisStatusAPI = {
    overview: () => request('/materials/analysis/overview'),
    pause: () => request('/materials/analysis/pause', { method: 'POST' }),
    resume: () => request('/materials/analysis/resume', { method: 'POST' }),
    status: (materialId) => request(`/materials/${materialId}/analysis-status`),
    /** 다시 시도. 그 자료의 작업을 앞으로 당긴다. */
    retry: (materialId) => request(`/materials/${materialId}/analysis-status/retry`, { method: 'POST' }),
    /** 이 프로젝트와의 연결 변경안을 다시 만든다(변경안이 옛 구조 기준일 때). */
    retryLink: (materialId, courseId) =>
        request(`/materials/${materialId}/analysis-status/retry-link?courseId=${courseId}`, { method: 'POST' }),
    /** 분석된 구간(역할·위치·발췌). "원문 보기"가 쓴다. */
    sections: (materialId) => request(`/materials/${materialId}/sections`),
    section: (sectionId) => request(`/material-sections/${sectionId}`),
};

/**
 * 과제. 원본은 하나(course_assignments)다 — 프로젝트·오늘·계획이 전부 이걸 읽는다.
 * 모든 변경 요청은 version을 실어 보내고, 어긋나면 409(다른 곳에서 먼저 바뀜)다.
 */
export const assignmentAPI = {
    listByCourse: (courseId) => request(`/courses/${courseId}/assignments`),
    /** 확정·미완료 과제 전부(마감 순). 오늘 화면용. */
    listOpen: () => request('/assignments'),
    create: ({ courseId = null, title, dueKind = null, dueDate = null, dueAt = null }) =>
        request('/assignments', {
            method: 'POST',
            body: JSON.stringify({ courseId, title, dueKind, dueDate, dueAt }),
        }),
    /** answer: CONFIRMED | NOT_ASSIGNMENT | LATER | DUPLICATE(+duplicateOfAssignmentId) */
    answer: (assignmentId, { answer, duplicateOfAssignmentId = null, version }) =>
        request(`/assignments/${assignmentId}/answer`, {
            method: 'PATCH',
            body: JSON.stringify({ answer, duplicateOfAssignmentId, version }),
        }),
    /** dueKind: UNKNOWN | NONE | DATE(+dueDate) | DATETIME(+dueAt). "이 날짜 맞아요"도 이 요청이다. */
    setDue: (assignmentId, { dueKind, dueDate = null, dueAt = null, version }) =>
        request(`/assignments/${assignmentId}/due`, {
            method: 'PATCH',
            body: JSON.stringify({ dueKind, dueDate, dueAt, version }),
        }),
    rename: (assignmentId, { title, version }) =>
        request(`/assignments/${assignmentId}/title`, {
            method: 'PATCH',
            body: JSON.stringify({ title, version }),
        }),
    /** 완료 체크/해제. 그 과제를 끝냈다는 사용자 확인 하나다. */
    setCompleted: (assignmentId, { completed, version }) =>
        request(`/assignments/${assignmentId}/completed`, {
            method: 'PATCH',
            body: JSON.stringify({ completed, version }),
        }),
};

/**
 * 자료 정리 변경안. 분석이 만들고 사용자가 적용한다. 적용은 전부 아니면 전무이고,
 * 변경안을 만든 뒤 학습 구조가 바뀌었으면 409(TOPIC_TREE_CONFLICT)다.
 */
/**
 * 업로드·분석 묶음.
 *
 * 흐름: estimate(고르는 동안 미리보기) → create(구성원 고정) → 자리마다 upload → get(진행률).
 * 진행 상태의 원본은 서버다. 브라우저 타이머로 진행률을 만들지 않는다.
 */
export const analysisBatchAPI = {
    /** 저장하지 않고 예상 시간만. files: [{ filename, sizeBytes }] */
    estimate: (files) =>
        request('/materials/analysis/estimate', {
            method: 'POST',
            body: JSON.stringify({ files }),
        }),

    /** 묶음을 연다. 여기서 구성원이 고정된다 — 분석 중 추가 업로드는 새 묶음이 된다. */
    create: ({ courseId = null, files }) =>
        request('/materials/analysis/batches', {
            method: 'POST',
            body: JSON.stringify({ courseId, files }),
        }),

    get: (batchId) => request(`/materials/analysis/batches/${batchId}`),

    /**
     * @deprecated 최대 5개에서 잘린다. 옛 화면 호환용. listOpenPage로 끝까지 넘긴다.
     */
    listOpen: (courseId = null) =>
        request(`/materials/analysis/batches${courseId == null ? '' : `?courseId=${courseId}`}`),

    /**
     * 아직 도는 묶음 한 쪽. { batches, nextCursor, totalOpen }.
     * nextCursor가 null이 될 때까지 넘겨야 전부다 — 한 쪽만 보고 빠진 것을 끝났다고 추측하지 않는다.
     */
    listOpenPage: ({ courseId = null, cursor = null, limit = 20 } = {}) => {
        const params = new URLSearchParams();
        if (courseId != null) params.set('courseId', courseId);
        if (cursor != null) params.set('cursor', cursor);
        params.set('limit', limit);
        return request(`/materials/analysis/batches/open?${params.toString()}`);
    },
};

/**
 * 프로젝트 단위 자료 정리.
 *
 * 자료별 변경안(topicChangeProposalAPI)을 대신한다. 한 프로젝트에 연결된 분석 완료 자료를
 * 함께 보고 정리안 하나를 만든다 — 자료별로 만들면 같은 개념을 건드리는 제안끼리 충돌한다.
 */
export const projectTidyAPI = {
    get: (courseId) => request(`/courses/${courseId}/tidy`),

    /**
     * [이 프로젝트 자료 정리]. refresh=true면 [새 자료 반영해 다시 정리].
     * instruction이 있으면 그 지시를 붙여 자료를 다시 보며 정리한다(검토 중인 안이 있어도 새로 만든다).
     */
    request: (courseId, { refresh = false, instruction = null, focusTopicIds = null } = {}) =>
        request(`/courses/${courseId}/tidy?refresh=${refresh ? 'true' : 'false'}`, {
            method: 'POST',
            ...(instruction ? { body: JSON.stringify({ instruction, focusTopicIds }) } : {}),
        }),

    /**
     * 검토 중 고친 것 저장(자동 저장). 트리는 바뀌지 않는다.
     * body: { editRevision, edits: { [changeId]: { excluded, title } } }
     */
    saveEdits: (proposalId, body) =>
        request(`/project-tidy/${proposalId}/edits`, {
            method: 'PUT',
            body: JSON.stringify(body),
        }),

    /** body: { revision, editRevision, baseTreeVersion, selectedChangeIds, titleOverrides } */
    apply: (proposalId, body) =>
        request(`/project-tidy/${proposalId}/apply`, {
            method: 'POST',
            body: JSON.stringify(body),
        }),

    /**
     * 실패한 정리를 <요청 때의 입력 그대로> 다시 한다. 그 사이 끝난 자료는 섞지 않는다 —
     * 최신을 반영하려면 request(courseId, { refresh: true }).
     */
    retry: (courseId) => request(`/courses/${courseId}/tidy/retry`, { method: 'POST' }),

    dismiss: (courseId) => request(`/courses/${courseId}/tidy/dismiss`, { method: 'POST' }),

    history: (courseId) => request(`/courses/${courseId}/tidy/history`),
};

/**
 * 학습 구조 조정. 직접 조작·말로 한 요청 모두 정리안(검토 → 선택 적용)으로 들어간다 — 여기서 바로 바뀌는 것은 없다.
 * 응답 { tidy, summary, question, dropped, added }.
 */
export const structureAPI = {
    /** ops: TopicChangeOp[] (RENAME·MOVE·MERGE·SPLIT·CLASS·MATERIAL_WEEK·SCOPE_EXCLUDE) */
    manual: (courseId, ops, note = null) =>
        request(`/courses/${courseId}/structure/manual`, { method: 'POST', body: JSON.stringify({ ops, note }) }),
    /** "교재 5장을 3장보다 먼저 수업했어" 같은 요청을 변경안으로 해석한다(모델 1회). */
    request: (courseId, text, focusTopicIds = null) =>
        request(`/courses/${courseId}/structure/requests`, {
            method: 'POST', body: JSON.stringify({ text, focusTopicIds }),
        }),
    /** 사용자가 정정한 실제 수업 진행과 범위 제외 */
    corrections: (courseId) => request(`/courses/${courseId}/corrections`),
    removeExclusion: (courseId, exclusionId) =>
        request(`/courses/${courseId}/scope-exclusions/${exclusionId}`, { method: 'DELETE' }),
};

/**
 * 프로젝트 교재: 어느 책인가(서지)·그 책의 목차. 조회는 규칙 추출이라 모델을 부르지 않는다.
 * apply: 고른 칸만, 화면이 본 지금 값(expected)과 다르면 409.
 */
export const textbookAPI = {
    get: (courseId) => request(`/courses/${courseId}/textbook`),
    apply: (courseId, { materialId, values, expected, expectedVersion }) =>
        request(`/courses/${courseId}/textbook/apply`, {
            method: 'POST', body: JSON.stringify({ materialId, values, expected, expectedVersion }),
        }),
    /** 강의계획서에 적힌 교재 하나를 지금 교재로(판 대조). */
    applyClue: (courseId, { materialId, title, expectedVersion }) =>
        request(`/courses/${courseId}/textbook/clue/apply`, {
            method: 'POST', body: JSON.stringify({ materialId, title, expectedVersion }),
        }),
    /** 웹에서 찾은 판 중 하나를 지금 교재로(판 대조, 그 조회의 후보만). */
    choose: (courseId, { lookupId, revisionId, expectedVersion }) =>
        request(`/courses/${courseId}/textbook/web/choose`, {
            method: 'POST', body: JSON.stringify({ lookupId, revisionId, expectedVersion }),
        }),
    /** 지금 근거로 다시 찾기(서버 백그라운드). */
    retry: (courseId) => request(`/courses/${courseId}/textbook/web/retry`, { method: 'POST' }),
    /** 사용자가 준 도서 상세 페이지 링크로 찾기. */
    link: (courseId, url) =>
        request(`/courses/${courseId}/textbook/web/link`, { method: 'POST', body: JSON.stringify({ url }) }),
    /** 교재 단서를 외부로 보내 찾을지. */
    setEnabled: (courseId, enabled) =>
        request(`/courses/${courseId}/textbook/web/enabled`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
    /** 어느 책인지 적혀 있지 않은 업로드 목차를 지금 교재의 목차로 잇는다. */
    linkToc: (courseId, { materialId, expectedVersion }) =>
        request(`/courses/${courseId}/textbook/toc-link`, {
            method: 'POST', body: JSON.stringify({ materialId, expectedVersion }),
        }),
};

/** @deprecated 자료별 변경안. 2026-09-21에 프로젝트 단위 정리(projectTidyAPI)로 옮겼다. 이력 조회만 남는다. */
export const topicChangeProposalAPI = {
    listByCourse: (courseId, includeResolved = false) =>
        request(`/courses/${courseId}/topic-change-proposals?includeResolved=${includeResolved ? 'true' : 'false'}`),
    get: (proposalId) => request(`/topic-change-proposals/${proposalId}`),
    /** body: { selectedOpIndexes?: number[], titleOverrides?: {[index]: string} } */
    apply: (proposalId, body = null) =>
        request(`/topic-change-proposals/${proposalId}/apply`, {
            method: 'POST',
            body: JSON.stringify(body ?? {}),
        }),
    dismiss: (proposalId) => request(`/topic-change-proposals/${proposalId}/dismiss`, { method: 'POST' }),
};

// ===== consult-workspace (agent B) =====
/**
 * 프로젝트 전체 학습 지도. 서버가 아직 이 경로를 모르면 404가 오고, 화면이 기존 트리·변경안·자료
 * 목록으로 같은 모양을 직접 조립한다(ProjectLearningMap의 fallback).
 */
export const learningMapAPI = {
    get: (courseId) => request(`/courses/${courseId}/learning-map`),
};

/**
 * 자료 주차 확인. GET은 추천을 보여 줄 뿐이고, 자리를 정하는 것은 place(한 자료)와 applySuggestions(화면에 보인
 * 추천 일괄)뿐이다. place의 source가 'SUGGESTION'이면 서버가 지금 추천과 대조하고, 다르면 409
 * (E409_036, MATERIAL_WEEK_SUGGESTION_CHANGED)로 거절한다 — 화면은 다시 읽어야 한다.
 */
export const materialWeekAPI = {
    review: (courseId) => request(`/courses/${courseId}/material-weeks`),
    /** placement: 'WEEK' | 'COURSE_WIDE' | 'UNASSIGNED', weeks: WEEK일 때만, source: 'USER' | 'SUGGESTION' */
    place: (courseId, materialId, { placement, weeks = [], source = 'USER' }) =>
        request(`/courses/${courseId}/material-weeks/${materialId}`, {
            method: 'PUT',
            body: JSON.stringify({ placement, weeks, source }),
        }),
    /** items: [{ materialId, placement, week }] — 화면에 보였던 추천 그대로 */
    applySuggestions: (courseId, items) =>
        request(`/courses/${courseId}/material-weeks/apply-suggestions`, {
            method: 'POST',
            body: JSON.stringify({ items }),
        }),
};

/**
 * 수업 확인(학습 이벤트 1단계). 끝난 수업 중 아직 확인하지 않은 회차를 묻고, 회차마다 "다룬 수업자료 구간"을 받는다.
 * 확인 요청 전체가 한 트랜잭션이다 — 409면 다른 곳에서 먼저 바뀐 것이니 pending을 다시 읽는다.
 */
export const classSessionAPI = {
    pending: (courseId, days = 14) => request(`/courses/${courseId}/class-sessions/pending?days=${days}`),
    /** items: [{ routineId, sourceDate, expectedRevision, action: 'COVERED'|'UNKNOWN_CONTENT'|'CANCELLED'|'ABSENT', sources }] */
    confirm: (courseId, items) =>
        request('/class-sessions', {
            method: 'PUT',
            body: JSON.stringify({ courseId, items }),
        }),
    setPrompt: (courseId, enabled) =>
        request(`/courses/${courseId}/class-prompt`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled }),
        }),
};

/** 점검 활동(선택). 자기평가로 저장된다 — 완료·숙달이 아니다. 204. */
export const selfCheckAPI = {
    submit: (courseId, items) =>
        request(`/courses/${courseId}/self-checks`, {
            method: 'POST',
            body: JSON.stringify({ items }),
        }),
};

/*
 * "AI가 이해한 내 상황"의 변경 경로. contextAPI 본체는 위에서 조회 전용으로 선언돼 있어서
 * 여기서 메서드만 덧붙인다 — 이미 누가 붙여 뒀으면 덮어쓰지 않는다.
 * 세 응답 모두 staleDraftIds(영향받는 열린 초안)를 실어 줄 수 있다. DELETE가 204면 null이 온다.
 */
contextAPI.update = contextAPI.update ?? ((contextId, content) =>
    request(`/contexts/${contextId}`, { method: 'PATCH', body: JSON.stringify({ content }) }));
contextAPI.confirm = contextAPI.confirm ?? ((contextId) =>
    request(`/contexts/${contextId}/confirm`, { method: 'POST' }));
contextAPI.remove = contextAPI.remove ?? ((contextId) =>
    request(`/contexts/${contextId}`, { method: 'DELETE' }));
/** 고치기(종류·단원·도움 수준까지). 비운 칸은 서버가 그대로 둔다. topicId 0은 단원 연결 끊기. */
contextAPI.edit = contextAPI.edit ?? ((contextId, { content, kind, topicId, help, label }) =>
    request(`/contexts/${contextId}`, {
        method: 'PATCH', body: JSON.stringify({ content, kind, topicId, help, label }),
    }));
/*
 * (2026-12-07, 설계 22번 §7·§12) 지우기는 두 가지다 — archive(이것만 지우기: 같은 말을 다시 하면 다시 기억)와
 * remove(DELETE, 다시 기억하지 않기: 같은 내용을 저장하지 않음). 있던 기억이 바뀐 일(상담·정리·내가 한 교체·보관·기간·지우기)은
 * changes로 보고, restoreChange로 되살린다 — 그 기억의 마지막 변경만, 되살려도 겹치지 않을 때만(아니면 409와 이유).
 */
contextAPI.archive = contextAPI.archive ?? ((contextId) =>
    request(`/contexts/${contextId}/archive`, { method: 'POST' }));
/** 최근 바뀐 기억(새것부터). [{ changeId, action, actor, createdAt, undoneAt, content, newContent, reason, restorable, … }] */
contextAPI.changes = contextAPI.changes ?? (({ days, limit } = {}) => {
    const params = new URLSearchParams();
    if (days != null) params.set('days', String(days));
    if (limit != null) params.set('limit', String(limit));
    const query = params.toString();
    return request(`/contexts/changes${query ? `?${query}` : ''}`);
});
contextAPI.restoreChange = contextAPI.restoreChange ?? ((changeId) =>
    request(`/contexts/changes/${changeId}/restore`, { method: 'POST' }));

// ===== study-memory =====
/** 프로젝트 사실 카드 — 상담·계획이 받는 것과 같은 "확인된 상태". 읽기 전용(고치기는 contextAPI). */
export const studyStateAPI = {
    get: (courseId) => request(`/courses/${courseId}/study-state`),
};
// ===== /consult-workspace (agent B) =====

// ===== consult-workspace (agent A) =====
/**
 * 상담 화면의 "내가 이해한 내용" 고치기. 경로는 contextAPI와 같지만(PATCH /contexts/{id}) 본문을
 * 객체({ content })로 받는다 — 상담 패널은 응답의 staleDraftIds(영향받는 열린 초안)를 읽어 초안을
 * "갱신 필요"로 표시해야 해서, 호출 모양을 이쪽에서 고정해 둔다.
 */
export const consultContextAPI = {
    update: (contextId, { content }) =>
        request(`/contexts/${contextId}`, { method: 'PATCH', body: JSON.stringify({ content }) }),
    /**
     * 계획 상담 첫머리 질문(겹침·가까운 마감·쓸 시간, 최대 3개). 서버가 데이터에서 고르고 AI를 부르지 않는다.
     * [{ id, kind, question, choices: [{ label, message }] }] — message가 null이면 "직접 말하기"다.
     */
    openingQuestions: () => request('/ai/consult/opening-questions'),
    /** 상담 카드의 [되돌리기] — 이번 턴에 바뀐 기억을 되돌린다(contextAPI.restoreChange와 같은 경로). */
    restoreChange: (changeId) =>
        request(`/contexts/changes/${changeId}/restore`, { method: 'POST' }),
};
// ===== /consult-workspace (agent A) =====
