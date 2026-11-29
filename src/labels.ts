// 상태·이벤트 라벨은 이 파일에서만 정의한다 (fs.md 2-3)
export type TaskStatus = 'NOT_STARTED' | 'DRAFTING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'
export type EpisodeStatus = 'PENDING' | 'TRANSLATING' | 'FAILED' | 'IN_REVIEW' | 'APPROVED_ALL' | 'FINALIZED'
export type WorkStatus = 'UNASSIGNED' | 'SETUP' | 'IN_PROGRESS' | 'COMPLETED'

export interface StatusMeta {
  label: string
  cls: string // 글자·점 색
}

export const STATUS: Record<TaskStatus | EpisodeStatus | WorkStatus, StatusMeta> = {
  NOT_STARTED: { label: '작업 전', cls: 'text-ink/60' },
  DRAFTING: { label: '작성 중', cls: 'text-ink' },
  SUBMITTED: { label: '제출', cls: 'text-brand' },
  APPROVED: { label: '승인', cls: 'text-ok' },
  REJECTED: { label: '반려', cls: 'text-reject' },
  PENDING: { label: '번역 대기', cls: 'text-ink/60' },
  TRANSLATING: { label: '번역 중', cls: 'text-brand' },
  FAILED: { label: '번역 실패', cls: 'text-reject' },
  IN_REVIEW: { label: '검수 중', cls: 'text-brand' },
  APPROVED_ALL: { label: '승인 완료', cls: 'text-ok' },
  FINALIZED: { label: '확정', cls: 'text-ink' },
  UNASSIGNED: { label: '배정 대기', cls: 'text-ink/60' },
  SETUP: { label: '기준 수립 중', cls: 'text-verify' },
  IN_PROGRESS: { label: '진행 중', cls: 'text-brand' },
  COMPLETED: { label: '완료', cls: 'text-ok' },
}

export type EventType =
  | 'WORK_CREATED' | 'EPISODE_ADDED' | 'WORK_ASSIGNED' | 'GUIDELINE_CONFIRMED' | 'TRANSLATION_COMPLETED'
  | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'EPISODE_APPROVED_ALL' | 'FINALIZED' | 'WORK_COMPLETED'

export interface DemoEvent {
  type: EventType
  at: string
  ep?: number
  reviewer?: 'A' | 'B' | 'C'
  round?: number
  version?: number
  count?: number
}

// 의뢰자용 문구 (fs.md 6장). who = "검수자 B" 또는 담당자 화면의 "검수자 B · 이름"
export function eventText(e: DemoEvent, who = `검수자 ${e.reviewer}`): string {
  switch (e.type) {
    case 'WORK_CREATED': return '작품이 등록되었습니다'
    case 'EPISODE_ADDED': return `${e.ep}화 원고가 등록되었습니다`
    case 'WORK_ASSIGNED': return `작업자가 배정되었습니다 (검수자 ${e.count}명)`
    case 'GUIDELINE_CONFIRMED': return `번역 기준 v${e.version}가 확정되었습니다`
    case 'TRANSLATION_COMPLETED': return `${e.ep}화 AI 초벌 번역이 완료되었습니다`
    case 'SUBMITTED': return `${e.ep}화 · ${who}가 검수본을 제출했습니다 (${e.round}회차)`
    case 'APPROVED': return `${e.ep}화 · ${who} 검수본이 승인되었습니다`
    case 'REJECTED': return `${e.ep}화 · ${who} 검수본이 보완 요청되었습니다`
    case 'EPISODE_APPROVED_ALL': return `${e.ep}화 검수가 모두 승인되었습니다`
    case 'FINALIZED': return `${e.ep}화 최종본이 확정되었습니다`
    case 'WORK_COMPLETED': return '모든 화의 번역이 완료되었습니다'
  }
}

// 한국 시간 YYYY-MM-DD HH:mm
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
export const fmtHM = (iso: string) => fmtTime(iso).slice(11)

// Gold 판정: 서버 코드 → 화면 문구 (server 모드)
export const GOLD_VERDICT = { CORRECTED: '교정됨', NOT_CORRECTED: '미교정', UNDETERMINED: '판정 불가' } as const
export const GOLD_METHOD = { RULE: '규칙', LLM: 'AI' } as const

// 작품 장르 (F-02 작품 등록)
export const GENRES = ['판타지', '로맨스', '무협', '현대', '기타'] as const

// 역할 (헤더 역할 표시)
export const ROLE_LABEL = { CLIENT: '의뢰자', MANAGER: '담당자', REVIEWER: '검수자', ADMIN: '관리자' } as const

// 번역 실패 유형 (F-05 실패 카드)
export const ERROR_TYPE: Record<string, string> = {
  TIMEOUT: '응답 시간 초과', API_ERROR: 'API 오류', FORMAT_ERROR: '출력 형식 오류 (문장 수·번호 불일치, 빈 번역)',
  CACHE_MISS: '데모 모드: 저장된 결과 없음', INTERRUPTED: '서버 재시작으로 중단됨',
}
