# OGEUM NEST

학교 알림장(부서별 일정) + 기자재 수리신청 웹앱입니다.

현재 프로젝트는 다음 구조로 동작합니다.
- 프론트엔드: React + Vite
- 백엔드 API: Express (`server.ts`)
- 데이터베이스/파일: Supabase (Postgres + Storage)
- 배포 대상: Vercel

## 1. Supabase 준비

1. Supabase 프로젝트를 생성합니다.
2. SQL Editor에서 `supabase/schema.sql` 파일 내용을 실행합니다.
3. Storage 버킷 `attachments`가 생성되었는지 확인합니다.
4. `Settings > API`에서 아래 값을 확인합니다.
- `Project URL` -> `SUPABASE_URL`
- `service_role key` -> `SUPABASE_SERVICE_ROLE_KEY`

## 2. 환경변수 설정

`.env.local` 파일을 만들고 아래를 설정하세요.

```env
SUPABASE_URL="https://YOUR_PROJECT_ID.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY"
SUPABASE_STORAGE_BUCKET="attachments"
```

## 3. 로컬 실행

```bash
npm install
npm run dev
```

기본 실행 주소: `http://localhost:3000`

## 4. Vercel 배포

1. Vercel에 Git 저장소를 연결합니다.
2. 프로젝트 환경변수에 아래 값을 동일하게 등록합니다.
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_STORAGE_BUCKET` (선택, 기본 `attachments`)
3. 배포하면 정적 프론트는 `dist`로, API는 `api/[...route].ts`를 통해 동작합니다.

## 5. 현재 구현 범위

- 알림장 내용 저장/수정/조회: Supabase `schedules`
- 기자재 수리신청 저장/수정/완료처리/조회: Supabase `repairs`
- 부서 코드/이름 관리: Supabase `departments`
- 첨부파일 업로드: Supabase Storage `attachments`

UI는 기존 시제품 디자인을 유지한 상태에서 데이터 저장소만 Supabase로 교체했습니다.

배포 연동 테스트 메모: 2026-03-28
