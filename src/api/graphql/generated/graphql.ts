// @ts-nocheck
/* eslint-disable */
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
import { GraphQLClient, RequestOptions } from 'graphql-request';
import { gql } from '../transport';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
type GraphQLClientRequestHeaders = RequestOptions['requestHeaders'];
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  Cursor: { input: unknown; output: unknown; }
  Duration: { input: unknown; output: unknown; }
  LongString: { input: unknown; output: unknown; }
  Upload: { input: unknown; output: unknown; }
};

export type AboutServerPayload = {
  __typename?: 'AboutServerPayload';
  buildTime: Scalars['LongString']['output'];
  buildType: Scalars['String']['output'];
  discord: Scalars['String']['output'];
  github: Scalars['String']['output'];
  name: Scalars['String']['output'];
  platformInfo: PlatformInfo;
  /** @deprecated The version includes the revision as the patch number */
  revision: Scalars['String']['output'];
  version: Scalars['String']['output'];
};

export type AboutWebUi = {
  __typename?: 'AboutWebUI';
  channel: WebUiChannel;
  tag: Scalars['String']['output'];
  updateTimestamp: Scalars['LongString']['output'];
};

export type AddExtensionStoreInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  indexUrl: Scalars['String']['input'];
};

export type AddExtensionStorePayload = {
  __typename?: 'AddExtensionStorePayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  extensionStore: ExtensionStoreType;
};

export enum AuthMode {
  BasicAuth = 'BASIC_AUTH',
  None = 'NONE',
  SimpleLogin = 'SIMPLE_LOGIN',
  UiLogin = 'UI_LOGIN'
}

export enum BackupRestoreState {
  Failure = 'FAILURE',
  Idle = 'IDLE',
  RestoringCategories = 'RESTORING_CATEGORIES',
  RestoringManga = 'RESTORING_MANGA',
  RestoringMeta = 'RESTORING_META',
  RestoringSettings = 'RESTORING_SETTINGS',
  Success = 'SUCCESS'
}

export type BackupRestoreStatus = {
  __typename?: 'BackupRestoreStatus';
  mangaProgress: Scalars['Int']['output'];
  state: BackupRestoreState;
  totalManga: Scalars['Int']['output'];
};

export type BindTrackInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  mangaId: Scalars['Int']['input'];
  private?: InputMaybe<Scalars['Boolean']['input']>;
  remoteId: Scalars['LongString']['input'];
  trackerId: Scalars['Int']['input'];
};

export type BindTrackPayload = {
  __typename?: 'BindTrackPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  trackRecord: TrackRecordType;
};

export type BindTrackRecordInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  mangaId: Scalars['Int']['input'];
  trackRecordId: Scalars['Int']['input'];
};

export type BindTrackRecordPayload = {
  __typename?: 'BindTrackRecordPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  trackRecord: TrackRecordType;
};

export type BooleanFilterInput = {
  distinctFrom?: InputMaybe<Scalars['Boolean']['input']>;
  distinctFromAll?: InputMaybe<Array<Scalars['Boolean']['input']>>;
  distinctFromAny?: InputMaybe<Array<Scalars['Boolean']['input']>>;
  equalTo?: InputMaybe<Scalars['Boolean']['input']>;
  greaterThan?: InputMaybe<Scalars['Boolean']['input']>;
  greaterThanOrEqualTo?: InputMaybe<Scalars['Boolean']['input']>;
  in?: InputMaybe<Array<Scalars['Boolean']['input']>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<Scalars['Boolean']['input']>;
  lessThanOrEqualTo?: InputMaybe<Scalars['Boolean']['input']>;
  notDistinctFrom?: InputMaybe<Scalars['Boolean']['input']>;
  notEqualTo?: InputMaybe<Scalars['Boolean']['input']>;
  notEqualToAll?: InputMaybe<Array<Scalars['Boolean']['input']>>;
  notEqualToAny?: InputMaybe<Array<Scalars['Boolean']['input']>>;
  notIn?: InputMaybe<Array<Scalars['Boolean']['input']>>;
};

export type CategoryConditionInput = {
  default?: InputMaybe<Scalars['Boolean']['input']>;
  id?: InputMaybe<Scalars['Int']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  order?: InputMaybe<Scalars['Int']['input']>;
};

export type CategoryEdge = Edge & {
  __typename?: 'CategoryEdge';
  cursor: Scalars['Cursor']['output'];
  node: CategoryType;
};

export type CategoryFilterInput = {
  and?: InputMaybe<Array<CategoryFilterInput>>;
  default?: InputMaybe<BooleanFilterInput>;
  id?: InputMaybe<IntFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  not?: InputMaybe<CategoryFilterInput>;
  or?: InputMaybe<Array<CategoryFilterInput>>;
  order?: InputMaybe<IntFilterInput>;
};

export enum CategoryJobStatus {
  Skipped = 'SKIPPED',
  Updating = 'UPDATING'
}

export type CategoryMetaType = MetaType & {
  __typename?: 'CategoryMetaType';
  category: CategoryType;
  categoryId: Scalars['Int']['output'];
  key: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type CategoryMetaTypeInput = {
  categoryId: Scalars['Int']['input'];
  key: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export type CategoryNodeList = NodeList & {
  __typename?: 'CategoryNodeList';
  edges: Array<CategoryEdge>;
  nodes: Array<CategoryType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum CategoryOrderBy {
  Id = 'ID',
  Name = 'NAME',
  Order = 'ORDER'
}

export type CategoryOrderInput = {
  by: CategoryOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type CategoryType = {
  __typename?: 'CategoryType';
  default: Scalars['Boolean']['output'];
  id: Scalars['Int']['output'];
  includeInDownload: IncludeOrExclude;
  includeInUpdate: IncludeOrExclude;
  isDefaultCategory: Scalars['Boolean']['output'];
  mangas: MangaNodeList;
  meta: Array<CategoryMetaType>;
  name: Scalars['String']['output'];
  order: Scalars['Int']['output'];
};

export type CategoryUpdateType = {
  __typename?: 'CategoryUpdateType';
  category: CategoryType;
  status: CategoryJobStatus;
};

export enum CbzMediaType {
  Compatible = 'COMPATIBLE',
  Legacy = 'LEGACY',
  Modern = 'MODERN'
}

export type ChapterConditionInput = {
  chapterNumber?: InputMaybe<Scalars['Float']['input']>;
  fetchedAt?: InputMaybe<Scalars['LongString']['input']>;
  id?: InputMaybe<Scalars['Int']['input']>;
  isBookmarked?: InputMaybe<Scalars['Boolean']['input']>;
  isDownloaded?: InputMaybe<Scalars['Boolean']['input']>;
  isRead?: InputMaybe<Scalars['Boolean']['input']>;
  lastPageRead?: InputMaybe<Scalars['Int']['input']>;
  lastReadAt?: InputMaybe<Scalars['LongString']['input']>;
  mangaId?: InputMaybe<Scalars['Int']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  pageCount?: InputMaybe<Scalars['Int']['input']>;
  realUrl?: InputMaybe<Scalars['String']['input']>;
  scanlator?: InputMaybe<Scalars['String']['input']>;
  sourceOrder?: InputMaybe<Scalars['Int']['input']>;
  uploadDate?: InputMaybe<Scalars['LongString']['input']>;
  url?: InputMaybe<Scalars['String']['input']>;
};

export type ChapterDownloadReorderInput = {
  chapterId: Scalars['Int']['input'];
  to: Scalars['Int']['input'];
};

export type ChapterEdge = Edge & {
  __typename?: 'ChapterEdge';
  cursor: Scalars['Cursor']['output'];
  node: ChapterType;
};

export type ChapterFilterInput = {
  and?: InputMaybe<Array<ChapterFilterInput>>;
  chapterNumber?: InputMaybe<DoubleFilterInput>;
  fetchedAt?: InputMaybe<LongFilterInput>;
  id?: InputMaybe<IntFilterInput>;
  inLibrary?: InputMaybe<BooleanFilterInput>;
  isBookmarked?: InputMaybe<BooleanFilterInput>;
  isDownloaded?: InputMaybe<BooleanFilterInput>;
  isRead?: InputMaybe<BooleanFilterInput>;
  lastPageRead?: InputMaybe<IntFilterInput>;
  lastReadAt?: InputMaybe<LongFilterInput>;
  mangaId?: InputMaybe<IntFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  not?: InputMaybe<ChapterFilterInput>;
  or?: InputMaybe<Array<ChapterFilterInput>>;
  pageCount?: InputMaybe<IntFilterInput>;
  realUrl?: InputMaybe<StringFilterInput>;
  scanlator?: InputMaybe<StringFilterInput>;
  sourceOrder?: InputMaybe<IntFilterInput>;
  uploadDate?: InputMaybe<LongFilterInput>;
  url?: InputMaybe<StringFilterInput>;
};

export type ChapterMetaType = MetaType & {
  __typename?: 'ChapterMetaType';
  chapter: ChapterType;
  chapterId: Scalars['Int']['output'];
  key: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type ChapterMetaTypeInput = {
  chapterId: Scalars['Int']['input'];
  key: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export type ChapterNodeList = NodeList & {
  __typename?: 'ChapterNodeList';
  edges: Array<ChapterEdge>;
  nodes: Array<ChapterType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum ChapterOrderBy {
  ChapterNumber = 'CHAPTER_NUMBER',
  FetchedAt = 'FETCHED_AT',
  Id = 'ID',
  LastReadAt = 'LAST_READ_AT',
  Name = 'NAME',
  SourceOrder = 'SOURCE_ORDER',
  UploadDate = 'UPLOAD_DATE'
}

export type ChapterOrderInput = {
  by: ChapterOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type ChapterType = {
  __typename?: 'ChapterType';
  chapterNumber: Scalars['Float']['output'];
  fetchedAt: Scalars['LongString']['output'];
  id: Scalars['Int']['output'];
  isBookmarked: Scalars['Boolean']['output'];
  isDownloaded: Scalars['Boolean']['output'];
  isRead: Scalars['Boolean']['output'];
  lastPageRead: Scalars['Int']['output'];
  lastReadAt: Scalars['LongString']['output'];
  manga: MangaType;
  mangaId: Scalars['Int']['output'];
  meta: Array<ChapterMetaType>;
  name: Scalars['String']['output'];
  pageCount: Scalars['Int']['output'];
  realUrl?: Maybe<Scalars['String']['output']>;
  scanlator?: Maybe<Scalars['String']['output']>;
  sourceOrder: Scalars['Int']['output'];
  uploadDate: Scalars['LongString']['output'];
  url: Scalars['String']['output'];
};

export type CheckBoxFilter = {
  __typename?: 'CheckBoxFilter';
  default: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
};

export type CheckBoxPreference = {
  __typename?: 'CheckBoxPreference';
  currentValue?: Maybe<Scalars['Boolean']['output']>;
  default: Scalars['Boolean']['output'];
  enabled: Scalars['Boolean']['output'];
  key?: Maybe<Scalars['String']['output']>;
  summary?: Maybe<Scalars['String']['output']>;
  title?: Maybe<Scalars['String']['output']>;
  visible: Scalars['Boolean']['output'];
};

export type CheckForServerUpdatesPayload = {
  __typename?: 'CheckForServerUpdatesPayload';
  channel: Scalars['String']['output'];
  tag: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type ClearCachedImagesInput = {
  cachedPages?: InputMaybe<Scalars['Boolean']['input']>;
  cachedThumbnails?: InputMaybe<Scalars['Boolean']['input']>;
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  downloadedThumbnails?: InputMaybe<Scalars['Boolean']['input']>;
};

export type ClearCachedImagesPayload = {
  __typename?: 'ClearCachedImagesPayload';
  cachedPages?: Maybe<Scalars['Boolean']['output']>;
  cachedThumbnails?: Maybe<Scalars['Boolean']['output']>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadedThumbnails?: Maybe<Scalars['Boolean']['output']>;
};

export type ClearCookiesAndCacheInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type ClearCookiesAndCachePayload = {
  __typename?: 'ClearCookiesAndCachePayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type ClearDownloaderInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type ClearDownloaderPayload = {
  __typename?: 'ClearDownloaderPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type ConnectKoSyncAccountInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  password: Scalars['String']['input'];
  serverAddress: Scalars['String']['input'];
  username: Scalars['String']['input'];
};

export enum ContentWarning {
  Mixed = 'MIXED',
  Nsfw = 'NSFW',
  Safe = 'SAFE'
}

export type ContentWarningFilterInput = {
  distinctFrom?: InputMaybe<ContentWarning>;
  distinctFromAll?: InputMaybe<Array<ContentWarning>>;
  distinctFromAny?: InputMaybe<Array<ContentWarning>>;
  equalTo?: InputMaybe<ContentWarning>;
  greaterThan?: InputMaybe<ContentWarning>;
  greaterThanOrEqualTo?: InputMaybe<ContentWarning>;
  in?: InputMaybe<Array<ContentWarning>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<ContentWarning>;
  lessThanOrEqualTo?: InputMaybe<ContentWarning>;
  notDistinctFrom?: InputMaybe<ContentWarning>;
  notEqualTo?: InputMaybe<ContentWarning>;
  notEqualToAll?: InputMaybe<Array<ContentWarning>>;
  notEqualToAny?: InputMaybe<Array<ContentWarning>>;
  notIn?: InputMaybe<Array<ContentWarning>>;
};

export type CreateBackupInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  flags?: InputMaybe<PartialBackupFlagsInput>;
};

export type CreateBackupPayload = {
  __typename?: 'CreateBackupPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  url: Scalars['String']['output'];
};

export type CreateCategoryInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  default?: InputMaybe<Scalars['Boolean']['input']>;
  includeInDownload?: InputMaybe<IncludeOrExclude>;
  includeInUpdate?: InputMaybe<IncludeOrExclude>;
  name: Scalars['String']['input'];
  order?: InputMaybe<Scalars['Int']['input']>;
};

export type CreateCategoryPayload = {
  __typename?: 'CreateCategoryPayload';
  category: CategoryType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export enum DatabaseType {
  H2 = 'H2',
  Postgresql = 'POSTGRESQL'
}

export type DeleteCategoryInput = {
  categoryId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type DeleteCategoryMetaInput = {
  categoryId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  key: Scalars['String']['input'];
};

export type DeleteCategoryMetaPayload = {
  __typename?: 'DeleteCategoryMetaPayload';
  category: CategoryType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta?: Maybe<CategoryMetaType>;
};

export type DeleteCategoryMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<DeleteCategoryMetasItemInput>;
};

export type DeleteCategoryMetasItemInput = {
  categoryIds: Array<Scalars['Int']['input']>;
  keys?: InputMaybe<Array<Scalars['String']['input']>>;
  prefixes?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type DeleteCategoryMetasPayload = {
  __typename?: 'DeleteCategoryMetasPayload';
  categories: Array<CategoryType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<CategoryMetaType>;
};

export type DeleteCategoryPayload = {
  __typename?: 'DeleteCategoryPayload';
  category?: Maybe<CategoryType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  mangas: Array<MangaType>;
};

export type DeleteChapterMetaInput = {
  chapterId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  key: Scalars['String']['input'];
};

export type DeleteChapterMetaPayload = {
  __typename?: 'DeleteChapterMetaPayload';
  chapter: ChapterType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta?: Maybe<ChapterMetaType>;
};

export type DeleteChapterMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<DeleteChapterMetasItemInput>;
};

export type DeleteChapterMetasItemInput = {
  chapterIds: Array<Scalars['Int']['input']>;
  keys?: InputMaybe<Array<Scalars['String']['input']>>;
  prefixes?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type DeleteChapterMetasPayload = {
  __typename?: 'DeleteChapterMetasPayload';
  chapters: Array<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<ChapterMetaType>;
};

export type DeleteDownloadedChapterInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
};

export type DeleteDownloadedChapterPayload = {
  __typename?: 'DeleteDownloadedChapterPayload';
  chapters: ChapterType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type DeleteDownloadedChaptersInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
};

export type DeleteDownloadedChaptersPayload = {
  __typename?: 'DeleteDownloadedChaptersPayload';
  chapters: Array<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type DeleteGlobalMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  key: Scalars['String']['input'];
};

export type DeleteGlobalMetaPayload = {
  __typename?: 'DeleteGlobalMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta?: Maybe<GlobalMetaType>;
};

export type DeleteGlobalMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  keys?: InputMaybe<Array<Scalars['String']['input']>>;
  prefixes?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type DeleteGlobalMetasPayload = {
  __typename?: 'DeleteGlobalMetasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<GlobalMetaType>;
};

export type DeleteMangaMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  key: Scalars['String']['input'];
  mangaId: Scalars['Int']['input'];
};

export type DeleteMangaMetaPayload = {
  __typename?: 'DeleteMangaMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  manga: MangaType;
  meta?: Maybe<MangaMetaType>;
};

export type DeleteMangaMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<DeleteMangaMetasItemInput>;
};

export type DeleteMangaMetasItemInput = {
  keys?: InputMaybe<Array<Scalars['String']['input']>>;
  mangaIds: Array<Scalars['Int']['input']>;
  prefixes?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type DeleteMangaMetasPayload = {
  __typename?: 'DeleteMangaMetasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  mangas: Array<MangaType>;
  metas: Array<MangaMetaType>;
};

export type DeleteSourceMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  key: Scalars['String']['input'];
  sourceId: Scalars['LongString']['input'];
};

export type DeleteSourceMetaPayload = {
  __typename?: 'DeleteSourceMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta?: Maybe<SourceMetaType>;
  source?: Maybe<SourceType>;
};

export type DeleteSourceMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<DeleteSourceMetasItemInput>;
};

export type DeleteSourceMetasItemInput = {
  keys?: InputMaybe<Array<Scalars['String']['input']>>;
  prefixes?: InputMaybe<Array<Scalars['String']['input']>>;
  sourceIds: Array<Scalars['LongString']['input']>;
};

export type DeleteSourceMetasPayload = {
  __typename?: 'DeleteSourceMetasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<SourceMetaType>;
  sources: Array<SourceType>;
};

export type DequeueChapterDownloadInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
};

export type DequeueChapterDownloadPayload = {
  __typename?: 'DequeueChapterDownloadPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type DequeueChapterDownloadsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
};

export type DequeueChapterDownloadsPayload = {
  __typename?: 'DequeueChapterDownloadsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type DoubleFilterInput = {
  distinctFrom?: InputMaybe<Scalars['Float']['input']>;
  distinctFromAll?: InputMaybe<Array<Scalars['Float']['input']>>;
  distinctFromAny?: InputMaybe<Array<Scalars['Float']['input']>>;
  equalTo?: InputMaybe<Scalars['Float']['input']>;
  greaterThan?: InputMaybe<Scalars['Float']['input']>;
  greaterThanOrEqualTo?: InputMaybe<Scalars['Float']['input']>;
  in?: InputMaybe<Array<Scalars['Float']['input']>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<Scalars['Float']['input']>;
  lessThanOrEqualTo?: InputMaybe<Scalars['Float']['input']>;
  notDistinctFrom?: InputMaybe<Scalars['Float']['input']>;
  notEqualTo?: InputMaybe<Scalars['Float']['input']>;
  notEqualToAll?: InputMaybe<Array<Scalars['Float']['input']>>;
  notEqualToAny?: InputMaybe<Array<Scalars['Float']['input']>>;
  notIn?: InputMaybe<Array<Scalars['Float']['input']>>;
};

export type DownloadChangedInput = {
  maxUpdates?: InputMaybe<Scalars['Int']['input']>;
};

export type DownloadEdge = Edge & {
  __typename?: 'DownloadEdge';
  cursor: Scalars['Cursor']['output'];
  node: DownloadType;
};

export type DownloadNodeList = NodeList & {
  __typename?: 'DownloadNodeList';
  edges: Array<DownloadEdge>;
  nodes: Array<DownloadType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum DownloadState {
  Downloading = 'DOWNLOADING',
  Error = 'ERROR',
  Finished = 'FINISHED',
  Queued = 'QUEUED'
}

export type DownloadStatus = {
  __typename?: 'DownloadStatus';
  queue: Array<DownloadType>;
  state: DownloaderState;
};

export type DownloadType = {
  __typename?: 'DownloadType';
  chapter: ChapterType;
  manga: MangaType;
  position: Scalars['Int']['output'];
  progress: Scalars['Float']['output'];
  state: DownloadState;
  tries: Scalars['Int']['output'];
};

export type DownloadUpdate = {
  __typename?: 'DownloadUpdate';
  download: DownloadType;
  type: DownloadUpdateType;
};

export enum DownloadUpdateType {
  Dequeued = 'DEQUEUED',
  Error = 'ERROR',
  Finished = 'FINISHED',
  Paused = 'PAUSED',
  Position = 'POSITION',
  Progress = 'PROGRESS',
  Queued = 'QUEUED',
  Stopped = 'STOPPED'
}

export type DownloadUpdates = {
  __typename?: 'DownloadUpdates';
  initial?: Maybe<Array<DownloadType>>;
  omittedUpdates: Scalars['Boolean']['output'];
  state: DownloaderState;
  updates: Array<DownloadUpdate>;
};

export enum DownloaderState {
  Started = 'STARTED',
  Stopped = 'STOPPED'
}

export type Edge = {
  cursor: Scalars['Cursor']['output'];
  node: Node;
};

export type EditTextPreference = {
  __typename?: 'EditTextPreference';
  currentValue?: Maybe<Scalars['String']['output']>;
  default?: Maybe<Scalars['String']['output']>;
  dialogMessage?: Maybe<Scalars['String']['output']>;
  dialogTitle?: Maybe<Scalars['String']['output']>;
  enabled: Scalars['Boolean']['output'];
  key?: Maybe<Scalars['String']['output']>;
  summary?: Maybe<Scalars['String']['output']>;
  text?: Maybe<Scalars['String']['output']>;
  title?: Maybe<Scalars['String']['output']>;
  visible: Scalars['Boolean']['output'];
};

export type EnqueueChapterDownloadInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
};

export type EnqueueChapterDownloadPayload = {
  __typename?: 'EnqueueChapterDownloadPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type EnqueueChapterDownloadsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
};

export type EnqueueChapterDownloadsPayload = {
  __typename?: 'EnqueueChapterDownloadsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type ExtensionConditionInput = {
  apkName?: InputMaybe<Scalars['String']['input']>;
  apkUrl?: InputMaybe<Scalars['String']['input']>;
  contentWarning?: InputMaybe<ContentWarning>;
  extensionLib?: InputMaybe<Scalars['String']['input']>;
  hasUpdate?: InputMaybe<Scalars['Boolean']['input']>;
  iconUrl?: InputMaybe<Scalars['String']['input']>;
  isInstalled?: InputMaybe<Scalars['Boolean']['input']>;
  isObsolete?: InputMaybe<Scalars['Boolean']['input']>;
  jarUrl?: InputMaybe<Scalars['String']['input']>;
  lang?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
  pkgName?: InputMaybe<Scalars['String']['input']>;
  storeIndexUrl?: InputMaybe<Scalars['String']['input']>;
  versionCode?: InputMaybe<Scalars['Int']['input']>;
  versionCodeLong?: InputMaybe<Scalars['LongString']['input']>;
  versionName?: InputMaybe<Scalars['String']['input']>;
};

export type ExtensionEdge = Edge & {
  __typename?: 'ExtensionEdge';
  cursor: Scalars['Cursor']['output'];
  node: ExtensionType;
};

export type ExtensionFilterInput = {
  and?: InputMaybe<Array<ExtensionFilterInput>>;
  apkName?: InputMaybe<StringFilterInput>;
  apkUrl?: InputMaybe<StringFilterInput>;
  contentWarning?: InputMaybe<ContentWarningFilterInput>;
  extensionLib?: InputMaybe<StringFilterInput>;
  hasUpdate?: InputMaybe<BooleanFilterInput>;
  iconUrl?: InputMaybe<StringFilterInput>;
  isInstalled?: InputMaybe<BooleanFilterInput>;
  isObsolete?: InputMaybe<BooleanFilterInput>;
  jarUrl?: InputMaybe<StringFilterInput>;
  lang?: InputMaybe<StringFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  not?: InputMaybe<ExtensionFilterInput>;
  or?: InputMaybe<Array<ExtensionFilterInput>>;
  pkgName?: InputMaybe<StringFilterInput>;
  storeIndexUrl?: InputMaybe<StringFilterInput>;
  versionCodeLong?: InputMaybe<LongFilterInput>;
  versionName?: InputMaybe<StringFilterInput>;
};

export type ExtensionNodeList = NodeList & {
  __typename?: 'ExtensionNodeList';
  edges: Array<ExtensionEdge>;
  nodes: Array<ExtensionType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum ExtensionOrderBy {
  /** @deprecated  */
  ApkName = 'APK_NAME',
  Name = 'NAME',
  PkgName = 'PKG_NAME'
}

export type ExtensionOrderInput = {
  by: ExtensionOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type ExtensionStoreConditionInput = {
  id?: InputMaybe<Scalars['Int']['input']>;
  indexUrl?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type ExtensionStoreEdge = Edge & {
  __typename?: 'ExtensionStoreEdge';
  cursor: Scalars['Cursor']['output'];
  node: ExtensionStoreType;
};

export type ExtensionStoreFilterInput = {
  and?: InputMaybe<Array<ExtensionStoreFilterInput>>;
  indexUrl?: InputMaybe<StringFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  not?: InputMaybe<ExtensionStoreFilterInput>;
  or?: InputMaybe<Array<ExtensionStoreFilterInput>>;
};

export type ExtensionStoreNodeList = NodeList & {
  __typename?: 'ExtensionStoreNodeList';
  edges: Array<ExtensionStoreEdge>;
  nodes: Array<ExtensionStoreType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum ExtensionStoreOrderBy {
  IndexUrl = 'INDEX_URL',
  Name = 'NAME'
}

export type ExtensionStoreOrderInput = {
  by: ExtensionStoreOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type ExtensionStoreType = {
  __typename?: 'ExtensionStoreType';
  badgeLabel: Scalars['String']['output'];
  contactDiscord?: Maybe<Scalars['String']['output']>;
  contactWebsite: Scalars['String']['output'];
  extensionListUrl?: Maybe<Scalars['String']['output']>;
  extensions: ExtensionNodeList;
  indexUrl: Scalars['String']['output'];
  isLegacy: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  signingKey: Scalars['String']['output'];
};

export type ExtensionType = {
  __typename?: 'ExtensionType';
  apkName?: Maybe<Scalars['String']['output']>;
  apkUrl?: Maybe<Scalars['String']['output']>;
  contentWarning: ContentWarning;
  extensionLib?: Maybe<Scalars['String']['output']>;
  extensionStore?: Maybe<ExtensionStoreType>;
  hasUpdate: Scalars['Boolean']['output'];
  iconUrl: Scalars['String']['output'];
  isInstalled: Scalars['Boolean']['output'];
  /** @deprecated Removed in extension api v1.6, replace with contentWarning */
  isNsfw: Scalars['Boolean']['output'];
  isObsolete: Scalars['Boolean']['output'];
  jarUrl?: Maybe<Scalars['String']['output']>;
  lang: Scalars['String']['output'];
  name: Scalars['String']['output'];
  pkgName: Scalars['String']['output'];
  /** @deprecated Removed in extension api v1.6, replace with storeIndexUrl */
  repo?: Maybe<Scalars['String']['output']>;
  source: SourceNodeList;
  storeIndexUrl?: Maybe<Scalars['String']['output']>;
  /** @deprecated Type was changed to Long, will be switched back to this variable name in the future., replace with versionCodeLong */
  versionCode: Scalars['Int']['output'];
  versionCodeLong: Scalars['LongString']['output'];
  versionName: Scalars['String']['output'];
};

export type FetchChapterPagesInput = {
  chapterId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  format?: InputMaybe<Scalars['String']['input']>;
};

export type FetchChapterPagesPayload = {
  __typename?: 'FetchChapterPagesPayload';
  chapter: ChapterType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  pages: Array<Scalars['String']['output']>;
  syncConflict?: Maybe<SyncConflictInfoType>;
};

export type FetchChaptersInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  mangaId: Scalars['Int']['input'];
};

export type FetchChaptersPayload = {
  __typename?: 'FetchChaptersPayload';
  chapters: Array<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type FetchExtensionsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type FetchExtensionsPayload = {
  __typename?: 'FetchExtensionsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  extensionStores: Array<ExtensionStoreType>;
  extensions: Array<ExtensionType>;
};

export type FetchMangaAndChaptersInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  fetchChapters: Scalars['Boolean']['input'];
  fetchManga: Scalars['Boolean']['input'];
  id: Scalars['Int']['input'];
};

export type FetchMangaAndChaptersPayload = {
  __typename?: 'FetchMangaAndChaptersPayload';
  chapters: Array<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  manga: MangaType;
};

export type FetchMangaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
};

export type FetchMangaPayload = {
  __typename?: 'FetchMangaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  manga: MangaType;
};

export type FetchSourceMangaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  filters?: InputMaybe<Array<FilterChangeInput>>;
  page: Scalars['Int']['input'];
  query?: InputMaybe<Scalars['String']['input']>;
  source: Scalars['LongString']['input'];
  type: FetchSourceMangaType;
};

export type FetchSourceMangaPayload = {
  __typename?: 'FetchSourceMangaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  hasNextPage: Scalars['Boolean']['output'];
  mangas: Array<MangaType>;
};

export enum FetchSourceMangaType {
  Latest = 'LATEST',
  Popular = 'POPULAR',
  Search = 'SEARCH'
}

export type FetchTrackInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  recordId: Scalars['Int']['input'];
};

export type FetchTrackPayload = {
  __typename?: 'FetchTrackPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  trackRecord: TrackRecordType;
};

export type Filter = CheckBoxFilter | GroupFilter | HeaderFilter | SelectFilter | SeparatorFilter | SortFilter | TextFilter | TriStateFilter;

export type FilterChangeInput = {
  checkBoxState?: InputMaybe<Scalars['Boolean']['input']>;
  groupChange?: InputMaybe<FilterChangeInput>;
  position: Scalars['Int']['input'];
  selectState?: InputMaybe<Scalars['Int']['input']>;
  sortState?: InputMaybe<SortSelectionInput>;
  textState?: InputMaybe<Scalars['String']['input']>;
  triState?: InputMaybe<TriState>;
};

export type GlobalMetaNodeList = NodeList & {
  __typename?: 'GlobalMetaNodeList';
  edges: Array<MetaEdge>;
  nodes: Array<GlobalMetaType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type GlobalMetaType = MetaType & {
  __typename?: 'GlobalMetaType';
  key: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type GlobalMetaTypeInput = {
  key: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export type GroupFilter = {
  __typename?: 'GroupFilter';
  filters: Array<Filter>;
  name: Scalars['String']['output'];
};

export type HeaderFilter = {
  __typename?: 'HeaderFilter';
  name: Scalars['String']['output'];
};

export enum IncludeOrExclude {
  Exclude = 'EXCLUDE',
  Include = 'INCLUDE',
  Unset = 'UNSET'
}

export type InstallExternalExtensionInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  extensionFile: Scalars['Upload']['input'];
};

export type InstallExternalExtensionPayload = {
  __typename?: 'InstallExternalExtensionPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  extension: ExtensionType;
};

export type IntFilterInput = {
  distinctFrom?: InputMaybe<Scalars['Int']['input']>;
  distinctFromAll?: InputMaybe<Array<Scalars['Int']['input']>>;
  distinctFromAny?: InputMaybe<Array<Scalars['Int']['input']>>;
  equalTo?: InputMaybe<Scalars['Int']['input']>;
  greaterThan?: InputMaybe<Scalars['Int']['input']>;
  greaterThanOrEqualTo?: InputMaybe<Scalars['Int']['input']>;
  in?: InputMaybe<Array<Scalars['Int']['input']>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<Scalars['Int']['input']>;
  lessThanOrEqualTo?: InputMaybe<Scalars['Int']['input']>;
  notDistinctFrom?: InputMaybe<Scalars['Int']['input']>;
  notEqualTo?: InputMaybe<Scalars['Int']['input']>;
  notEqualToAll?: InputMaybe<Array<Scalars['Int']['input']>>;
  notEqualToAny?: InputMaybe<Array<Scalars['Int']['input']>>;
  notIn?: InputMaybe<Array<Scalars['Int']['input']>>;
};

export type JvmInfo = {
  __typename?: 'JvmInfo';
  javaVersion: Scalars['String']['output'];
  vmName: Scalars['String']['output'];
  vmVendor: Scalars['String']['output'];
  vmVersion: Scalars['String']['output'];
};

export type KoSyncConnectPayload = {
  __typename?: 'KoSyncConnectPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  message?: Maybe<Scalars['String']['output']>;
  status: KoSyncStatusPayload;
};

export type KoSyncStatusPayload = {
  __typename?: 'KoSyncStatusPayload';
  isLoggedIn: Scalars['Boolean']['output'];
  serverAddress?: Maybe<Scalars['String']['output']>;
  username?: Maybe<Scalars['String']['output']>;
};

export enum KoreaderSyncChecksumMethod {
  Binary = 'BINARY',
  Filename = 'FILENAME'
}

export enum KoreaderSyncConflictStrategy {
  Disabled = 'DISABLED',
  KeepLocal = 'KEEP_LOCAL',
  KeepRemote = 'KEEP_REMOTE',
  Prompt = 'PROMPT'
}

export enum KoreaderSyncLegacyStrategy {
  Disabled = 'DISABLED',
  Prompt = 'PROMPT',
  Receive = 'RECEIVE',
  Send = 'SEND',
  Silent = 'SILENT'
}

export type LastUpdateTimestampPayload = {
  __typename?: 'LastUpdateTimestampPayload';
  timestamp: Scalars['LongString']['output'];
};

export type LibraryUpdateStatus = {
  __typename?: 'LibraryUpdateStatus';
  categoryUpdates: Array<CategoryUpdateType>;
  jobsInfo: UpdaterJobsInfoType;
  mangaUpdates: Array<MangaUpdateType>;
};

export type LibraryUpdateStatusChangedInput = {
  maxUpdates?: InputMaybe<Scalars['Int']['input']>;
};

export type ListPreference = {
  __typename?: 'ListPreference';
  currentValue?: Maybe<Scalars['String']['output']>;
  default?: Maybe<Scalars['String']['output']>;
  enabled: Scalars['Boolean']['output'];
  entries: Array<Scalars['String']['output']>;
  entryValues: Array<Scalars['String']['output']>;
  key?: Maybe<Scalars['String']['output']>;
  summary?: Maybe<Scalars['String']['output']>;
  title?: Maybe<Scalars['String']['output']>;
  visible: Scalars['Boolean']['output'];
};

export type LoginInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  password: Scalars['String']['input'];
  username: Scalars['String']['input'];
};

export type LoginPayload = {
  __typename?: 'LoginPayload';
  accessToken: Scalars['String']['output'];
  clientMutationId?: Maybe<Scalars['String']['output']>;
  refreshToken: Scalars['String']['output'];
};

export type LoginTrackerCredentialsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  password: Scalars['String']['input'];
  trackerId: Scalars['Int']['input'];
  username: Scalars['String']['input'];
};

export type LoginTrackerCredentialsPayload = {
  __typename?: 'LoginTrackerCredentialsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  isLoggedIn: Scalars['Boolean']['output'];
  tracker: TrackerType;
};

export type LoginTrackerOAuthInput = {
  callbackUrl: Scalars['String']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  trackerId: Scalars['Int']['input'];
};

export type LoginTrackerOAuthPayload = {
  __typename?: 'LoginTrackerOAuthPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  isLoggedIn: Scalars['Boolean']['output'];
  tracker: TrackerType;
};

export type LogoutKoSyncAccountInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type LogoutKoSyncAccountPayload = {
  __typename?: 'LogoutKoSyncAccountPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  status: KoSyncStatusPayload;
};

export type LogoutTrackerInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  trackerId: Scalars['Int']['input'];
};

export type LogoutTrackerPayload = {
  __typename?: 'LogoutTrackerPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  isLoggedIn: Scalars['Boolean']['output'];
  tracker: TrackerType;
};

export type LongFilterInput = {
  distinctFrom?: InputMaybe<Scalars['LongString']['input']>;
  distinctFromAll?: InputMaybe<Array<Scalars['LongString']['input']>>;
  distinctFromAny?: InputMaybe<Array<Scalars['LongString']['input']>>;
  equalTo?: InputMaybe<Scalars['LongString']['input']>;
  greaterThan?: InputMaybe<Scalars['LongString']['input']>;
  greaterThanOrEqualTo?: InputMaybe<Scalars['LongString']['input']>;
  in?: InputMaybe<Array<Scalars['LongString']['input']>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<Scalars['LongString']['input']>;
  lessThanOrEqualTo?: InputMaybe<Scalars['LongString']['input']>;
  notDistinctFrom?: InputMaybe<Scalars['LongString']['input']>;
  notEqualTo?: InputMaybe<Scalars['LongString']['input']>;
  notEqualToAll?: InputMaybe<Array<Scalars['LongString']['input']>>;
  notEqualToAny?: InputMaybe<Array<Scalars['LongString']['input']>>;
  notIn?: InputMaybe<Array<Scalars['LongString']['input']>>;
};

export type MangaConditionInput = {
  artist?: InputMaybe<Scalars['String']['input']>;
  author?: InputMaybe<Scalars['String']['input']>;
  categoryIds?: InputMaybe<Array<Scalars['Int']['input']>>;
  chaptersLastFetchedAt?: InputMaybe<Scalars['LongString']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  genre?: InputMaybe<Array<Scalars['String']['input']>>;
  id?: InputMaybe<Scalars['Int']['input']>;
  inLibrary?: InputMaybe<Scalars['Boolean']['input']>;
  inLibraryAt?: InputMaybe<Scalars['LongString']['input']>;
  initialized?: InputMaybe<Scalars['Boolean']['input']>;
  lastFetchedAt?: InputMaybe<Scalars['LongString']['input']>;
  realUrl?: InputMaybe<Scalars['String']['input']>;
  sourceId?: InputMaybe<Scalars['LongString']['input']>;
  status?: InputMaybe<MangaStatus>;
  thumbnailUrl?: InputMaybe<Scalars['String']['input']>;
  title?: InputMaybe<Scalars['String']['input']>;
  url?: InputMaybe<Scalars['String']['input']>;
};

export type MangaEdge = Edge & {
  __typename?: 'MangaEdge';
  cursor: Scalars['Cursor']['output'];
  node: MangaType;
};

export type MangaFilterInput = {
  and?: InputMaybe<Array<MangaFilterInput>>;
  artist?: InputMaybe<StringFilterInput>;
  author?: InputMaybe<StringFilterInput>;
  categoryId?: InputMaybe<IntFilterInput>;
  chaptersLastFetchedAt?: InputMaybe<LongFilterInput>;
  description?: InputMaybe<StringFilterInput>;
  genre?: InputMaybe<StringFilterInput>;
  id?: InputMaybe<IntFilterInput>;
  inLibrary?: InputMaybe<BooleanFilterInput>;
  inLibraryAt?: InputMaybe<LongFilterInput>;
  initialized?: InputMaybe<BooleanFilterInput>;
  lastFetchedAt?: InputMaybe<LongFilterInput>;
  not?: InputMaybe<MangaFilterInput>;
  or?: InputMaybe<Array<MangaFilterInput>>;
  realUrl?: InputMaybe<StringFilterInput>;
  sourceId?: InputMaybe<LongFilterInput>;
  status?: InputMaybe<MangaStatusFilterInput>;
  thumbnailUrl?: InputMaybe<StringFilterInput>;
  title?: InputMaybe<StringFilterInput>;
  url?: InputMaybe<StringFilterInput>;
};

export enum MangaJobStatus {
  Complete = 'COMPLETE',
  Failed = 'FAILED',
  Pending = 'PENDING',
  Running = 'RUNNING',
  Skipped = 'SKIPPED'
}

export type MangaMetaType = MetaType & {
  __typename?: 'MangaMetaType';
  key: Scalars['String']['output'];
  manga: MangaType;
  mangaId: Scalars['Int']['output'];
  value: Scalars['String']['output'];
};

export type MangaMetaTypeInput = {
  key: Scalars['String']['input'];
  mangaId: Scalars['Int']['input'];
  value: Scalars['String']['input'];
};

export type MangaNodeList = NodeList & {
  __typename?: 'MangaNodeList';
  edges: Array<MangaEdge>;
  nodes: Array<MangaType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum MangaOrderBy {
  Id = 'ID',
  InLibraryAt = 'IN_LIBRARY_AT',
  LastFetchedAt = 'LAST_FETCHED_AT',
  Title = 'TITLE'
}

export type MangaOrderInput = {
  by: MangaOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export enum MangaStatus {
  Cancelled = 'CANCELLED',
  Completed = 'COMPLETED',
  Licensed = 'LICENSED',
  Ongoing = 'ONGOING',
  OnHiatus = 'ON_HIATUS',
  PublishingFinished = 'PUBLISHING_FINISHED',
  Unknown = 'UNKNOWN'
}

export type MangaStatusFilterInput = {
  distinctFrom?: InputMaybe<MangaStatus>;
  distinctFromAll?: InputMaybe<Array<MangaStatus>>;
  distinctFromAny?: InputMaybe<Array<MangaStatus>>;
  equalTo?: InputMaybe<MangaStatus>;
  greaterThan?: InputMaybe<MangaStatus>;
  greaterThanOrEqualTo?: InputMaybe<MangaStatus>;
  in?: InputMaybe<Array<MangaStatus>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<MangaStatus>;
  lessThanOrEqualTo?: InputMaybe<MangaStatus>;
  notDistinctFrom?: InputMaybe<MangaStatus>;
  notEqualTo?: InputMaybe<MangaStatus>;
  notEqualToAll?: InputMaybe<Array<MangaStatus>>;
  notEqualToAny?: InputMaybe<Array<MangaStatus>>;
  notIn?: InputMaybe<Array<MangaStatus>>;
};

export type MangaType = {
  __typename?: 'MangaType';
  age?: Maybe<Scalars['LongString']['output']>;
  artist?: Maybe<Scalars['String']['output']>;
  author?: Maybe<Scalars['String']['output']>;
  bookmarkCount: Scalars['Int']['output'];
  categories: CategoryNodeList;
  chapters: ChapterNodeList;
  chaptersAge?: Maybe<Scalars['LongString']['output']>;
  chaptersLastFetchedAt?: Maybe<Scalars['LongString']['output']>;
  description?: Maybe<Scalars['String']['output']>;
  downloadCount: Scalars['Int']['output'];
  firstUnreadChapter?: Maybe<ChapterType>;
  genre: Array<Scalars['String']['output']>;
  hasDuplicateChapters: Scalars['Boolean']['output'];
  highestNumberedChapter?: Maybe<ChapterType>;
  id: Scalars['Int']['output'];
  inLibrary: Scalars['Boolean']['output'];
  inLibraryAt: Scalars['LongString']['output'];
  initialized: Scalars['Boolean']['output'];
  lastFetchedAt?: Maybe<Scalars['LongString']['output']>;
  lastReadChapter?: Maybe<ChapterType>;
  latestFetchedChapter?: Maybe<ChapterType>;
  latestReadChapter?: Maybe<ChapterType>;
  latestUploadedChapter?: Maybe<ChapterType>;
  meta: Array<MangaMetaType>;
  realUrl?: Maybe<Scalars['String']['output']>;
  source?: Maybe<SourceType>;
  sourceId: Scalars['LongString']['output'];
  status: MangaStatus;
  thumbnailUrl?: Maybe<Scalars['String']['output']>;
  thumbnailUrlLastFetched?: Maybe<Scalars['LongString']['output']>;
  title: Scalars['String']['output'];
  trackRecords: TrackRecordNodeList;
  unreadCount: Scalars['Int']['output'];
  updateStrategy: UpdateStrategy;
  url: Scalars['String']['output'];
};

export type MangaUpdateType = {
  __typename?: 'MangaUpdateType';
  manga: MangaType;
  status: MangaJobStatus;
};

export type MetaConditionInput = {
  key?: InputMaybe<Scalars['String']['input']>;
  value?: InputMaybe<Scalars['String']['input']>;
};

export type MetaEdge = Edge & {
  __typename?: 'MetaEdge';
  cursor: Scalars['Cursor']['output'];
  node: GlobalMetaType;
};

export type MetaFilterInput = {
  and?: InputMaybe<Array<MetaFilterInput>>;
  key?: InputMaybe<StringFilterInput>;
  not?: InputMaybe<MetaFilterInput>;
  or?: InputMaybe<Array<MetaFilterInput>>;
  value?: InputMaybe<StringFilterInput>;
};

export type MetaInput = {
  key: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export enum MetaOrderBy {
  Key = 'KEY',
  Value = 'VALUE'
}

export type MetaOrderInput = {
  by: MetaOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type MetaType = {
  key: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type MultiSelectListPreference = {
  __typename?: 'MultiSelectListPreference';
  currentValue?: Maybe<Array<Scalars['String']['output']>>;
  default?: Maybe<Array<Scalars['String']['output']>>;
  dialogMessage?: Maybe<Scalars['String']['output']>;
  dialogTitle?: Maybe<Scalars['String']['output']>;
  enabled: Scalars['Boolean']['output'];
  entries: Array<Scalars['String']['output']>;
  entryValues: Array<Scalars['String']['output']>;
  key?: Maybe<Scalars['String']['output']>;
  summary?: Maybe<Scalars['String']['output']>;
  title?: Maybe<Scalars['String']['output']>;
  visible: Scalars['Boolean']['output'];
};

export type Mutation = {
  __typename?: 'Mutation';
  addExtensionStore?: Maybe<AddExtensionStorePayload>;
  bindTrack: BindTrackPayload;
  bindTrackRecord?: Maybe<BindTrackRecordPayload>;
  clearCachedImages: ClearCachedImagesPayload;
  clearCookiesAndCache: ClearCookiesAndCachePayload;
  clearDownloader?: Maybe<ClearDownloaderPayload>;
  connectKoSyncAccount: KoSyncConnectPayload;
  createBackup: CreateBackupPayload;
  createCategory?: Maybe<CreateCategoryPayload>;
  deleteCategory?: Maybe<DeleteCategoryPayload>;
  deleteCategoryMeta?: Maybe<DeleteCategoryMetaPayload>;
  deleteCategoryMetas?: Maybe<DeleteCategoryMetasPayload>;
  deleteChapterMeta?: Maybe<DeleteChapterMetaPayload>;
  deleteChapterMetas?: Maybe<DeleteChapterMetasPayload>;
  deleteDownloadedChapter?: Maybe<DeleteDownloadedChapterPayload>;
  deleteDownloadedChapters?: Maybe<DeleteDownloadedChaptersPayload>;
  deleteGlobalMeta?: Maybe<DeleteGlobalMetaPayload>;
  deleteGlobalMetas?: Maybe<DeleteGlobalMetasPayload>;
  deleteMangaMeta?: Maybe<DeleteMangaMetaPayload>;
  deleteMangaMetas?: Maybe<DeleteMangaMetasPayload>;
  deleteSourceMeta?: Maybe<DeleteSourceMetaPayload>;
  deleteSourceMetas?: Maybe<DeleteSourceMetasPayload>;
  dequeueChapterDownload?: Maybe<DequeueChapterDownloadPayload>;
  dequeueChapterDownloads?: Maybe<DequeueChapterDownloadsPayload>;
  enqueueChapterDownload?: Maybe<EnqueueChapterDownloadPayload>;
  enqueueChapterDownloads?: Maybe<EnqueueChapterDownloadsPayload>;
  fetchChapterPages?: Maybe<FetchChapterPagesPayload>;
  /** @deprecated Deprecated in Tachiyomix 1.6, replace with fetchMangaAndChapters */
  fetchChapters?: Maybe<FetchChaptersPayload>;
  fetchExtensions?: Maybe<FetchExtensionsPayload>;
  /** @deprecated Deprecated in Tachiyomix 1.6, replace with fetchMangaAndChapters */
  fetchManga?: Maybe<FetchMangaPayload>;
  fetchMangaAndChapters?: Maybe<FetchMangaAndChaptersPayload>;
  fetchSourceManga?: Maybe<FetchSourceMangaPayload>;
  fetchTrack: FetchTrackPayload;
  installExternalExtension?: Maybe<InstallExternalExtensionPayload>;
  login: LoginPayload;
  loginTrackerCredentials: LoginTrackerCredentialsPayload;
  loginTrackerOAuth: LoginTrackerOAuthPayload;
  logoutKoSyncAccount: LogoutKoSyncAccountPayload;
  logoutTracker: LogoutTrackerPayload;
  pullKoSyncProgress?: Maybe<PullKoSyncProgressPayload>;
  pushKoSyncProgress?: Maybe<PushKoSyncProgressPayload>;
  refreshToken: RefreshTokenPayload;
  removeExtensionStore?: Maybe<RemoveExtensionStorePayload>;
  reorderChapterDownload?: Maybe<ReorderChapterDownloadPayload>;
  reorderChapterDownloads?: Maybe<ReorderChapterDownloadPayload>;
  resetSettings: ResetSettingsPayload;
  resetWebUIUpdateStatus?: Maybe<WebUiUpdateStatus>;
  restoreBackup: RestoreBackupPayload;
  setCategoryMeta?: Maybe<SetCategoryMetaPayload>;
  setCategoryMetas?: Maybe<SetCategoryMetasPayload>;
  setChapterMeta?: Maybe<SetChapterMetaPayload>;
  setChapterMetas?: Maybe<SetChapterMetasPayload>;
  setGlobalMeta?: Maybe<SetGlobalMetaPayload>;
  setGlobalMetas?: Maybe<SetGlobalMetasPayload>;
  setMangaMeta?: Maybe<SetMangaMetaPayload>;
  setMangaMetas?: Maybe<SetMangaMetasPayload>;
  setSettings: SetSettingsPayload;
  setSourceMeta?: Maybe<SetSourceMetaPayload>;
  setSourceMetas?: Maybe<SetSourceMetasPayload>;
  startDownloader?: Maybe<StartDownloaderPayload>;
  startSync: StartSyncPayload;
  stopDownloader?: Maybe<StopDownloaderPayload>;
  trackProgress?: Maybe<TrackProgressPayload>;
  unbindTrack: UnbindTrackPayload;
  updateCategories?: Maybe<UpdateCategoriesPayload>;
  updateCategory?: Maybe<UpdateCategoryPayload>;
  updateCategoryManga?: Maybe<UpdateCategoryMangaPayload>;
  updateCategoryOrder?: Maybe<UpdateCategoryOrderPayload>;
  updateChapter?: Maybe<UpdateChapterPayload>;
  updateChapters?: Maybe<UpdateChaptersPayload>;
  updateExtension?: Maybe<UpdateExtensionPayload>;
  updateExtensions?: Maybe<UpdateExtensionsPayload>;
  updateLibrary?: Maybe<UpdateLibraryPayload>;
  updateLibraryManga?: Maybe<UpdateLibraryMangaPayload>;
  updateManga?: Maybe<UpdateMangaPayload>;
  updateMangaCategories?: Maybe<UpdateMangaCategoriesPayload>;
  updateMangas?: Maybe<UpdateMangasPayload>;
  updateMangasCategories?: Maybe<UpdateMangasCategoriesPayload>;
  updateSourcePreference?: Maybe<UpdateSourcePreferencePayload>;
  updateStop: UpdateStopPayload;
  updateTrack: UpdateTrackPayload;
  updateWebUI?: Maybe<WebUiUpdatePayload>;
};


export type MutationAddExtensionStoreArgs = {
  input: AddExtensionStoreInput;
};


export type MutationBindTrackArgs = {
  input: BindTrackInput;
};


export type MutationBindTrackRecordArgs = {
  input: BindTrackRecordInput;
};


export type MutationClearCachedImagesArgs = {
  input: ClearCachedImagesInput;
};


export type MutationClearCookiesAndCacheArgs = {
  input?: InputMaybe<ClearCookiesAndCacheInput>;
};


export type MutationClearDownloaderArgs = {
  input: ClearDownloaderInput;
};


export type MutationConnectKoSyncAccountArgs = {
  input: ConnectKoSyncAccountInput;
};


export type MutationCreateBackupArgs = {
  input?: InputMaybe<CreateBackupInput>;
};


export type MutationCreateCategoryArgs = {
  input: CreateCategoryInput;
};


export type MutationDeleteCategoryArgs = {
  input: DeleteCategoryInput;
};


export type MutationDeleteCategoryMetaArgs = {
  input: DeleteCategoryMetaInput;
};


export type MutationDeleteCategoryMetasArgs = {
  input: DeleteCategoryMetasInput;
};


export type MutationDeleteChapterMetaArgs = {
  input: DeleteChapterMetaInput;
};


export type MutationDeleteChapterMetasArgs = {
  input: DeleteChapterMetasInput;
};


export type MutationDeleteDownloadedChapterArgs = {
  input: DeleteDownloadedChapterInput;
};


export type MutationDeleteDownloadedChaptersArgs = {
  input: DeleteDownloadedChaptersInput;
};


export type MutationDeleteGlobalMetaArgs = {
  input: DeleteGlobalMetaInput;
};


export type MutationDeleteGlobalMetasArgs = {
  input: DeleteGlobalMetasInput;
};


export type MutationDeleteMangaMetaArgs = {
  input: DeleteMangaMetaInput;
};


export type MutationDeleteMangaMetasArgs = {
  input: DeleteMangaMetasInput;
};


export type MutationDeleteSourceMetaArgs = {
  input: DeleteSourceMetaInput;
};


export type MutationDeleteSourceMetasArgs = {
  input: DeleteSourceMetasInput;
};


export type MutationDequeueChapterDownloadArgs = {
  input: DequeueChapterDownloadInput;
};


export type MutationDequeueChapterDownloadsArgs = {
  input: DequeueChapterDownloadsInput;
};


export type MutationEnqueueChapterDownloadArgs = {
  input: EnqueueChapterDownloadInput;
};


export type MutationEnqueueChapterDownloadsArgs = {
  input: EnqueueChapterDownloadsInput;
};


export type MutationFetchChapterPagesArgs = {
  input: FetchChapterPagesInput;
};


export type MutationFetchChaptersArgs = {
  input: FetchChaptersInput;
};


export type MutationFetchExtensionsArgs = {
  input: FetchExtensionsInput;
};


export type MutationFetchMangaArgs = {
  input: FetchMangaInput;
};


export type MutationFetchMangaAndChaptersArgs = {
  input: FetchMangaAndChaptersInput;
};


export type MutationFetchSourceMangaArgs = {
  input: FetchSourceMangaInput;
};


export type MutationFetchTrackArgs = {
  input: FetchTrackInput;
};


export type MutationInstallExternalExtensionArgs = {
  input: InstallExternalExtensionInput;
};


export type MutationLoginArgs = {
  input: LoginInput;
};


export type MutationLoginTrackerCredentialsArgs = {
  input: LoginTrackerCredentialsInput;
};


export type MutationLoginTrackerOAuthArgs = {
  input: LoginTrackerOAuthInput;
};


export type MutationLogoutKoSyncAccountArgs = {
  input: LogoutKoSyncAccountInput;
};


export type MutationLogoutTrackerArgs = {
  input: LogoutTrackerInput;
};


export type MutationPullKoSyncProgressArgs = {
  input: PullKoSyncProgressInput;
};


export type MutationPushKoSyncProgressArgs = {
  input: PushKoSyncProgressInput;
};


export type MutationRefreshTokenArgs = {
  input: RefreshTokenInput;
};


export type MutationRemoveExtensionStoreArgs = {
  input: RemoveExtensionStoreInput;
};


export type MutationReorderChapterDownloadArgs = {
  input: ReorderChapterDownloadInput;
};


export type MutationReorderChapterDownloadsArgs = {
  input: ReorderChapterDownloadsInput;
};


export type MutationResetSettingsArgs = {
  input: ResetSettingsInput;
};


export type MutationRestoreBackupArgs = {
  input: RestoreBackupInput;
};


export type MutationSetCategoryMetaArgs = {
  input: SetCategoryMetaInput;
};


export type MutationSetCategoryMetasArgs = {
  input: SetCategoryMetasInput;
};


export type MutationSetChapterMetaArgs = {
  input: SetChapterMetaInput;
};


export type MutationSetChapterMetasArgs = {
  input: SetChapterMetasInput;
};


export type MutationSetGlobalMetaArgs = {
  input: SetGlobalMetaInput;
};


export type MutationSetGlobalMetasArgs = {
  input: SetGlobalMetasInput;
};


export type MutationSetMangaMetaArgs = {
  input: SetMangaMetaInput;
};


export type MutationSetMangaMetasArgs = {
  input: SetMangaMetasInput;
};


export type MutationSetSettingsArgs = {
  input: SetSettingsInput;
};


export type MutationSetSourceMetaArgs = {
  input: SetSourceMetaInput;
};


export type MutationSetSourceMetasArgs = {
  input: SetSourceMetasInput;
};


export type MutationStartDownloaderArgs = {
  input: StartDownloaderInput;
};


export type MutationStartSyncArgs = {
  input: StartSyncInput;
};


export type MutationStopDownloaderArgs = {
  input: StopDownloaderInput;
};


export type MutationTrackProgressArgs = {
  input: TrackProgressInput;
};


export type MutationUnbindTrackArgs = {
  input: UnbindTrackInput;
};


export type MutationUpdateCategoriesArgs = {
  input: UpdateCategoriesInput;
};


export type MutationUpdateCategoryArgs = {
  input: UpdateCategoryInput;
};


export type MutationUpdateCategoryMangaArgs = {
  input: UpdateCategoryMangaInput;
};


export type MutationUpdateCategoryOrderArgs = {
  input: UpdateCategoryOrderInput;
};


export type MutationUpdateChapterArgs = {
  input: UpdateChapterInput;
};


export type MutationUpdateChaptersArgs = {
  input: UpdateChaptersInput;
};


export type MutationUpdateExtensionArgs = {
  input: UpdateExtensionInput;
};


export type MutationUpdateExtensionsArgs = {
  input: UpdateExtensionsInput;
};


export type MutationUpdateLibraryArgs = {
  input: UpdateLibraryInput;
};


export type MutationUpdateLibraryMangaArgs = {
  input: UpdateLibraryMangaInput;
};


export type MutationUpdateMangaArgs = {
  input: UpdateMangaInput;
};


export type MutationUpdateMangaCategoriesArgs = {
  input: UpdateMangaCategoriesInput;
};


export type MutationUpdateMangasArgs = {
  input: UpdateMangasInput;
};


export type MutationUpdateMangasCategoriesArgs = {
  input: UpdateMangasCategoriesInput;
};


export type MutationUpdateSourcePreferenceArgs = {
  input: UpdateSourcePreferenceInput;
};


export type MutationUpdateStopArgs = {
  input: UpdateStopInput;
};


export type MutationUpdateTrackArgs = {
  input: UpdateTrackInput;
};


export type MutationUpdateWebUiArgs = {
  input: WebUiUpdateInput;
};

export type Node = CategoryMetaType | CategoryType | ChapterMetaType | ChapterType | DownloadType | DownloadUpdate | ExtensionStoreType | ExtensionType | GlobalMetaType | MangaMetaType | MangaType | PartialSettingsType | SettingsType | SourceMetaType | SourceType | TrackRecordType | TrackerType;

export type NodeList = {
  edges: Array<Edge>;
  nodes: Array<Node>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type OsInfo = {
  __typename?: 'OSInfo';
  build?: Maybe<Scalars['String']['output']>;
  name: Scalars['String']['output'];
  version: Scalars['String']['output'];
};

export type PageInfo = {
  __typename?: 'PageInfo';
  endCursor?: Maybe<Scalars['Cursor']['output']>;
  hasNextPage: Scalars['Boolean']['output'];
  hasPreviousPage: Scalars['Boolean']['output'];
  startCursor?: Maybe<Scalars['Cursor']['output']>;
};

export type PartialBackupFlagsInput = {
  includeCategories?: InputMaybe<Scalars['Boolean']['input']>;
  includeChapters?: InputMaybe<Scalars['Boolean']['input']>;
  includeClientData?: InputMaybe<Scalars['Boolean']['input']>;
  includeHistory?: InputMaybe<Scalars['Boolean']['input']>;
  includeManga?: InputMaybe<Scalars['Boolean']['input']>;
  includeServerSettings?: InputMaybe<Scalars['Boolean']['input']>;
  includeTracking?: InputMaybe<Scalars['Boolean']['input']>;
};

export type PartialSettingsType = Settings & {
  __typename?: 'PartialSettingsType';
  authMode?: Maybe<AuthMode>;
  authPassword?: Maybe<Scalars['String']['output']>;
  authUsername?: Maybe<Scalars['String']['output']>;
  autoBackupIncludeCategories?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeChapters?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeClientData?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeHistory?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeManga?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeServerSettings?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeTracking?: Maybe<Scalars['Boolean']['output']>;
  /** @deprecated Replaced with autoDownloadNewChaptersLimit, replace with autoDownloadNewChaptersLimit */
  autoDownloadAheadLimit?: Maybe<Scalars['Int']['output']>;
  autoDownloadIgnoreReUploads?: Maybe<Scalars['Boolean']['output']>;
  autoDownloadNewChapters?: Maybe<Scalars['Boolean']['output']>;
  autoDownloadNewChaptersLimit?: Maybe<Scalars['Int']['output']>;
  backupInterval?: Maybe<Scalars['Int']['output']>;
  backupPath?: Maybe<Scalars['String']['output']>;
  backupTTL?: Maybe<Scalars['Int']['output']>;
  backupTime?: Maybe<Scalars['String']['output']>;
  /** @deprecated Removed - prefer authMode, replace with authMode */
  basicAuthEnabled?: Maybe<Scalars['Boolean']['output']>;
  /** @deprecated Removed - prefer authPassword, replace with authPassword */
  basicAuthPassword?: Maybe<Scalars['String']['output']>;
  /** @deprecated Removed - prefer authUsername, replace with authUsername */
  basicAuthUsername?: Maybe<Scalars['String']['output']>;
  databasePassword?: Maybe<Scalars['String']['output']>;
  databaseType?: Maybe<DatabaseType>;
  databaseUrl?: Maybe<Scalars['String']['output']>;
  databaseUsername?: Maybe<Scalars['String']['output']>;
  debugLogsEnabled?: Maybe<Scalars['Boolean']['output']>;
  downloadAsCbz?: Maybe<Scalars['Boolean']['output']>;
  downloadConversions?: Maybe<Array<SettingsDownloadConversionType>>;
  downloadsPath?: Maybe<Scalars['String']['output']>;
  electronPath?: Maybe<Scalars['String']['output']>;
  excludeCompleted?: Maybe<Scalars['Boolean']['output']>;
  excludeEntryWithUnreadChapters?: Maybe<Scalars['Boolean']['output']>;
  excludeNotStarted?: Maybe<Scalars['Boolean']['output']>;
  excludeUnreadChapters?: Maybe<Scalars['Boolean']['output']>;
  /** @deprecated Replaced with addExtensionStore and removeExtensionStore mutations, replace with extensionStores */
  extensionRepos?: Maybe<Array<Scalars['String']['output']>>;
  flareSolverrAsResponseFallback?: Maybe<Scalars['Boolean']['output']>;
  flareSolverrEnabled?: Maybe<Scalars['Boolean']['output']>;
  flareSolverrSessionName?: Maybe<Scalars['String']['output']>;
  flareSolverrSessionTtl?: Maybe<Scalars['Int']['output']>;
  flareSolverrTimeout?: Maybe<Scalars['Int']['output']>;
  flareSolverrUrl?: Maybe<Scalars['String']['output']>;
  globalUpdateInterval?: Maybe<Scalars['Float']['output']>;
  /** @deprecated Removed - does not do anything */
  gqlDebugLogsEnabled?: Maybe<Scalars['Boolean']['output']>;
  initialOpenInBrowserEnabled?: Maybe<Scalars['Boolean']['output']>;
  ip?: Maybe<Scalars['String']['output']>;
  jwtAudience?: Maybe<Scalars['String']['output']>;
  jwtRefreshExpiry?: Maybe<Scalars['Duration']['output']>;
  jwtTokenExpiry?: Maybe<Scalars['Duration']['output']>;
  kcefEnabled?: Maybe<Scalars['Boolean']['output']>;
  koreaderSyncChecksumMethod?: Maybe<KoreaderSyncChecksumMethod>;
  /** @deprecated Moved to preference store. Is supposed to be random and gets auto generated, replace with MOVE TO PREFERENCES */
  koreaderSyncDeviceId?: Maybe<Scalars['String']['output']>;
  koreaderSyncPercentageTolerance?: Maybe<Scalars['Float']['output']>;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncServerUrl?: Maybe<Scalars['String']['output']>;
  /** @deprecated Replaced with koreaderSyncStrategyForward and koreaderSyncStrategyBackward, replace with koreaderSyncStrategyForward, koreaderSyncStrategyBackward */
  koreaderSyncStrategy?: Maybe<KoreaderSyncLegacyStrategy>;
  koreaderSyncStrategyBackward?: Maybe<KoreaderSyncConflictStrategy>;
  koreaderSyncStrategyForward?: Maybe<KoreaderSyncConflictStrategy>;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncUserkey?: Maybe<Scalars['String']['output']>;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncUsername?: Maybe<Scalars['String']['output']>;
  localSourcePath?: Maybe<Scalars['String']['output']>;
  maxLogFileSize?: Maybe<Scalars['String']['output']>;
  maxLogFiles?: Maybe<Scalars['Int']['output']>;
  maxLogFolderSize?: Maybe<Scalars['String']['output']>;
  maxSourcesInParallel?: Maybe<Scalars['Int']['output']>;
  opdsCbzMimetype?: Maybe<CbzMediaType>;
  opdsChapterSortOrder?: Maybe<SortOrder>;
  opdsEnablePageReadProgress?: Maybe<Scalars['Boolean']['output']>;
  opdsItemsPerPage?: Maybe<Scalars['Int']['output']>;
  opdsMarkAsReadOnDownload?: Maybe<Scalars['Boolean']['output']>;
  opdsShowOnlyDownloadedChapters?: Maybe<Scalars['Boolean']['output']>;
  opdsShowOnlyUnreadChapters?: Maybe<Scalars['Boolean']['output']>;
  opdsSkipChapterMetadataFeed?: Maybe<Scalars['Boolean']['output']>;
  opdsUseBinaryFileSizes?: Maybe<Scalars['Boolean']['output']>;
  port?: Maybe<Scalars['Int']['output']>;
  serveConversions?: Maybe<Array<SettingsDownloadConversionType>>;
  socksProxyEnabled?: Maybe<Scalars['Boolean']['output']>;
  socksProxyHost?: Maybe<Scalars['String']['output']>;
  socksProxyPassword?: Maybe<Scalars['String']['output']>;
  socksProxyPort?: Maybe<Scalars['String']['output']>;
  socksProxyUsername?: Maybe<Scalars['String']['output']>;
  socksProxyVersion?: Maybe<Scalars['Int']['output']>;
  syncDataCategories?: Maybe<Scalars['Boolean']['output']>;
  syncDataChapters?: Maybe<Scalars['Boolean']['output']>;
  syncDataHistory?: Maybe<Scalars['Boolean']['output']>;
  syncDataManga?: Maybe<Scalars['Boolean']['output']>;
  syncDataTracking?: Maybe<Scalars['Boolean']['output']>;
  syncInterval?: Maybe<Scalars['Duration']['output']>;
  syncYomiApiKey?: Maybe<Scalars['String']['output']>;
  syncYomiEnabled?: Maybe<Scalars['Boolean']['output']>;
  syncYomiHost?: Maybe<Scalars['String']['output']>;
  systemTrayEnabled?: Maybe<Scalars['Boolean']['output']>;
  updateMangas?: Maybe<Scalars['Boolean']['output']>;
  useHikariConnectionPool?: Maybe<Scalars['Boolean']['output']>;
  webUIChannel?: Maybe<WebUiChannel>;
  webUIFlavor?: Maybe<WebUiFlavor>;
  webUIInterface?: Maybe<WebUiInterface>;
  webUIUpdateCheckInterval?: Maybe<Scalars['Float']['output']>;
};

export type PartialSettingsTypeInput = {
  authMode?: InputMaybe<AuthMode>;
  authPassword?: InputMaybe<Scalars['String']['input']>;
  authUsername?: InputMaybe<Scalars['String']['input']>;
  autoBackupIncludeCategories?: InputMaybe<Scalars['Boolean']['input']>;
  autoBackupIncludeChapters?: InputMaybe<Scalars['Boolean']['input']>;
  autoBackupIncludeClientData?: InputMaybe<Scalars['Boolean']['input']>;
  autoBackupIncludeHistory?: InputMaybe<Scalars['Boolean']['input']>;
  autoBackupIncludeManga?: InputMaybe<Scalars['Boolean']['input']>;
  autoBackupIncludeServerSettings?: InputMaybe<Scalars['Boolean']['input']>;
  autoBackupIncludeTracking?: InputMaybe<Scalars['Boolean']['input']>;
  autoDownloadIgnoreReUploads?: InputMaybe<Scalars['Boolean']['input']>;
  autoDownloadNewChapters?: InputMaybe<Scalars['Boolean']['input']>;
  autoDownloadNewChaptersLimit?: InputMaybe<Scalars['Int']['input']>;
  backupInterval?: InputMaybe<Scalars['Int']['input']>;
  backupPath?: InputMaybe<Scalars['String']['input']>;
  backupTTL?: InputMaybe<Scalars['Int']['input']>;
  backupTime?: InputMaybe<Scalars['String']['input']>;
  databasePassword?: InputMaybe<Scalars['String']['input']>;
  databaseType?: InputMaybe<DatabaseType>;
  databaseUrl?: InputMaybe<Scalars['String']['input']>;
  databaseUsername?: InputMaybe<Scalars['String']['input']>;
  debugLogsEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  downloadAsCbz?: InputMaybe<Scalars['Boolean']['input']>;
  downloadConversions?: InputMaybe<Array<SettingsDownloadConversionTypeInput>>;
  downloadsPath?: InputMaybe<Scalars['String']['input']>;
  electronPath?: InputMaybe<Scalars['String']['input']>;
  excludeCompleted?: InputMaybe<Scalars['Boolean']['input']>;
  excludeEntryWithUnreadChapters?: InputMaybe<Scalars['Boolean']['input']>;
  excludeNotStarted?: InputMaybe<Scalars['Boolean']['input']>;
  excludeUnreadChapters?: InputMaybe<Scalars['Boolean']['input']>;
  flareSolverrAsResponseFallback?: InputMaybe<Scalars['Boolean']['input']>;
  flareSolverrEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  flareSolverrSessionName?: InputMaybe<Scalars['String']['input']>;
  flareSolverrSessionTtl?: InputMaybe<Scalars['Int']['input']>;
  flareSolverrTimeout?: InputMaybe<Scalars['Int']['input']>;
  flareSolverrUrl?: InputMaybe<Scalars['String']['input']>;
  globalUpdateInterval?: InputMaybe<Scalars['Float']['input']>;
  initialOpenInBrowserEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  ip?: InputMaybe<Scalars['String']['input']>;
  jwtAudience?: InputMaybe<Scalars['String']['input']>;
  jwtRefreshExpiry?: InputMaybe<Scalars['Duration']['input']>;
  jwtTokenExpiry?: InputMaybe<Scalars['Duration']['input']>;
  kcefEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  koreaderSyncChecksumMethod?: InputMaybe<KoreaderSyncChecksumMethod>;
  koreaderSyncPercentageTolerance?: InputMaybe<Scalars['Float']['input']>;
  koreaderSyncStrategyBackward?: InputMaybe<KoreaderSyncConflictStrategy>;
  koreaderSyncStrategyForward?: InputMaybe<KoreaderSyncConflictStrategy>;
  localSourcePath?: InputMaybe<Scalars['String']['input']>;
  maxLogFileSize?: InputMaybe<Scalars['String']['input']>;
  maxLogFiles?: InputMaybe<Scalars['Int']['input']>;
  maxLogFolderSize?: InputMaybe<Scalars['String']['input']>;
  maxSourcesInParallel?: InputMaybe<Scalars['Int']['input']>;
  opdsCbzMimetype?: InputMaybe<CbzMediaType>;
  opdsChapterSortOrder?: InputMaybe<SortOrder>;
  opdsEnablePageReadProgress?: InputMaybe<Scalars['Boolean']['input']>;
  opdsItemsPerPage?: InputMaybe<Scalars['Int']['input']>;
  opdsMarkAsReadOnDownload?: InputMaybe<Scalars['Boolean']['input']>;
  opdsShowOnlyDownloadedChapters?: InputMaybe<Scalars['Boolean']['input']>;
  opdsShowOnlyUnreadChapters?: InputMaybe<Scalars['Boolean']['input']>;
  opdsSkipChapterMetadataFeed?: InputMaybe<Scalars['Boolean']['input']>;
  opdsUseBinaryFileSizes?: InputMaybe<Scalars['Boolean']['input']>;
  port?: InputMaybe<Scalars['Int']['input']>;
  serveConversions?: InputMaybe<Array<SettingsDownloadConversionTypeInput>>;
  socksProxyEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  socksProxyHost?: InputMaybe<Scalars['String']['input']>;
  socksProxyPassword?: InputMaybe<Scalars['String']['input']>;
  socksProxyPort?: InputMaybe<Scalars['String']['input']>;
  socksProxyUsername?: InputMaybe<Scalars['String']['input']>;
  socksProxyVersion?: InputMaybe<Scalars['Int']['input']>;
  syncDataCategories?: InputMaybe<Scalars['Boolean']['input']>;
  syncDataChapters?: InputMaybe<Scalars['Boolean']['input']>;
  syncDataHistory?: InputMaybe<Scalars['Boolean']['input']>;
  syncDataManga?: InputMaybe<Scalars['Boolean']['input']>;
  syncDataTracking?: InputMaybe<Scalars['Boolean']['input']>;
  syncInterval?: InputMaybe<Scalars['Duration']['input']>;
  syncYomiApiKey?: InputMaybe<Scalars['String']['input']>;
  syncYomiEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  syncYomiHost?: InputMaybe<Scalars['String']['input']>;
  systemTrayEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  updateMangas?: InputMaybe<Scalars['Boolean']['input']>;
  useHikariConnectionPool?: InputMaybe<Scalars['Boolean']['input']>;
  webUIChannel?: InputMaybe<WebUiChannel>;
  webUIFlavor?: InputMaybe<WebUiFlavor>;
  webUIInterface?: InputMaybe<WebUiInterface>;
  webUIUpdateCheckInterval?: InputMaybe<Scalars['Float']['input']>;
};

export type PlatformInfo = {
  __typename?: 'PlatformInfo';
  arch: Scalars['String']['output'];
  headless: Scalars['Boolean']['output'];
  jvm: JvmInfo;
  os: OsInfo;
};

export type Preference = CheckBoxPreference | EditTextPreference | ListPreference | MultiSelectListPreference | SwitchPreference;

export type PullKoSyncProgressInput = {
  chapterId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type PullKoSyncProgressPayload = {
  __typename?: 'PullKoSyncProgressPayload';
  chapter?: Maybe<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  syncConflict?: Maybe<SyncConflictInfoType>;
};

export type PushKoSyncProgressInput = {
  chapterId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type PushKoSyncProgressPayload = {
  __typename?: 'PushKoSyncProgressPayload';
  chapter?: Maybe<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  success: Scalars['Boolean']['output'];
};

export type Query = {
  __typename?: 'Query';
  aboutServer: AboutServerPayload;
  aboutWebUI: AboutWebUi;
  categories: CategoryNodeList;
  category: CategoryType;
  chapter: ChapterType;
  chapters: ChapterNodeList;
  checkForServerUpdates: Array<CheckForServerUpdatesPayload>;
  checkForWebUIUpdate: WebUiUpdateCheck;
  downloadStatus: DownloadStatus;
  extension: ExtensionType;
  extensionStore: ExtensionStoreType;
  extensionStores: ExtensionStoreNodeList;
  extensions: ExtensionNodeList;
  getWebUIUpdateStatus: WebUiUpdateStatus;
  koSyncStatus: KoSyncStatusPayload;
  lastSyncStatus?: Maybe<SyncStatus>;
  lastUpdateTimestamp: LastUpdateTimestampPayload;
  libraryUpdateStatus: LibraryUpdateStatus;
  manga: MangaType;
  mangas: MangaNodeList;
  meta: GlobalMetaType;
  metas: GlobalMetaNodeList;
  restoreStatus?: Maybe<BackupRestoreStatus>;
  searchTracker: SearchTrackerPayload;
  settings: SettingsType;
  source: SourceType;
  sources: SourceNodeList;
  trackRecord: TrackRecordType;
  trackRecords: TrackRecordNodeList;
  tracker: TrackerType;
  trackers: TrackerNodeList;
  /** @deprecated Replaced with libraryUpdateStatus, replace with libraryUpdateStatus */
  updateStatus: UpdateStatus;
  validateBackup: ValidateBackupResult;
};


export type QueryCategoriesArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<CategoryConditionInput>;
  filter?: InputMaybe<CategoryFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<CategoryOrderInput>>;
};


export type QueryCategoryArgs = {
  id: Scalars['Int']['input'];
};


export type QueryChapterArgs = {
  id: Scalars['Int']['input'];
};


export type QueryChaptersArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<ChapterConditionInput>;
  filter?: InputMaybe<ChapterFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<ChapterOrderInput>>;
};


export type QueryExtensionArgs = {
  pkgName: Scalars['String']['input'];
};


export type QueryExtensionStoreArgs = {
  indexUrl: Scalars['String']['input'];
};


export type QueryExtensionStoresArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<ExtensionStoreConditionInput>;
  filter?: InputMaybe<ExtensionStoreFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<ExtensionStoreOrderInput>>;
};


export type QueryExtensionsArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<ExtensionConditionInput>;
  filter?: InputMaybe<ExtensionFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<ExtensionOrderInput>>;
};


export type QueryMangaArgs = {
  id: Scalars['Int']['input'];
};


export type QueryMangasArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<MangaConditionInput>;
  filter?: InputMaybe<MangaFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<MangaOrderInput>>;
};


export type QueryMetaArgs = {
  key: Scalars['String']['input'];
};


export type QueryMetasArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<MetaConditionInput>;
  filter?: InputMaybe<MetaFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<MetaOrderInput>>;
};


export type QueryRestoreStatusArgs = {
  id: Scalars['String']['input'];
};


export type QuerySearchTrackerArgs = {
  input: SearchTrackerInput;
};


export type QuerySourceArgs = {
  id: Scalars['LongString']['input'];
};


export type QuerySourcesArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<SourceConditionInput>;
  filter?: InputMaybe<SourceFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<SourceOrderInput>>;
};


export type QueryTrackRecordArgs = {
  id: Scalars['Int']['input'];
};


export type QueryTrackRecordsArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<TrackRecordConditionInput>;
  filter?: InputMaybe<TrackRecordFilterInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<TrackRecordOrderInput>>;
};


export type QueryTrackerArgs = {
  id: Scalars['Int']['input'];
};


export type QueryTrackersArgs = {
  after?: InputMaybe<Scalars['Cursor']['input']>;
  before?: InputMaybe<Scalars['Cursor']['input']>;
  condition?: InputMaybe<TrackerConditionInput>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order?: InputMaybe<Array<TrackerOrderInput>>;
};


export type QueryValidateBackupArgs = {
  input: ValidateBackupInput;
};

export type RefreshTokenInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  refreshToken: Scalars['String']['input'];
};

export type RefreshTokenPayload = {
  __typename?: 'RefreshTokenPayload';
  accessToken: Scalars['String']['output'];
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type RemoveExtensionStoreInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  indexUrl: Scalars['String']['input'];
};

export type RemoveExtensionStorePayload = {
  __typename?: 'RemoveExtensionStorePayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  extensionStore?: Maybe<ExtensionStoreType>;
};

export type ReorderChapterDownloadInput = {
  chapterId: Scalars['Int']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  to: Scalars['Int']['input'];
};

export type ReorderChapterDownloadPayload = {
  __typename?: 'ReorderChapterDownloadPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type ReorderChapterDownloadsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  reorders: Array<ChapterDownloadReorderInput>;
};

export type ResetSettingsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type ResetSettingsPayload = {
  __typename?: 'ResetSettingsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  settings: SettingsType;
};

export type RestoreBackupInput = {
  backup: Scalars['Upload']['input'];
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  flags?: InputMaybe<PartialBackupFlagsInput>;
};

export type RestoreBackupPayload = {
  __typename?: 'RestoreBackupPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  status?: Maybe<BackupRestoreStatus>;
};

export type SearchTrackerInput = {
  query: Scalars['String']['input'];
  trackerId: Scalars['Int']['input'];
};

export type SearchTrackerPayload = {
  __typename?: 'SearchTrackerPayload';
  trackSearches: Array<TrackSearchType>;
};

export type SelectFilter = {
  __typename?: 'SelectFilter';
  default: Scalars['Int']['output'];
  name: Scalars['String']['output'];
  values: Array<Scalars['String']['output']>;
};

export type SeparatorFilter = {
  __typename?: 'SeparatorFilter';
  name: Scalars['String']['output'];
};

export type SetCategoryMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  meta: CategoryMetaTypeInput;
};

export type SetCategoryMetaPayload = {
  __typename?: 'SetCategoryMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta: CategoryMetaType;
};

export type SetCategoryMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<SetCategoryMetasItemInput>;
};

export type SetCategoryMetasItemInput = {
  categoryIds: Array<Scalars['Int']['input']>;
  metas: Array<MetaInput>;
};

export type SetCategoryMetasPayload = {
  __typename?: 'SetCategoryMetasPayload';
  categories: Array<CategoryType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<CategoryMetaType>;
};

export type SetChapterMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  meta: ChapterMetaTypeInput;
};

export type SetChapterMetaPayload = {
  __typename?: 'SetChapterMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta: ChapterMetaType;
};

export type SetChapterMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<SetChapterMetasItemInput>;
};

export type SetChapterMetasItemInput = {
  chapterIds: Array<Scalars['Int']['input']>;
  metas: Array<MetaInput>;
};

export type SetChapterMetasPayload = {
  __typename?: 'SetChapterMetasPayload';
  chapters: Array<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<ChapterMetaType>;
};

export type SetGlobalMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  meta: GlobalMetaTypeInput;
};

export type SetGlobalMetaPayload = {
  __typename?: 'SetGlobalMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta: GlobalMetaType;
};

export type SetGlobalMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  metas: Array<MetaInput>;
};

export type SetGlobalMetasPayload = {
  __typename?: 'SetGlobalMetasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<GlobalMetaType>;
};

export type SetMangaMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  meta: MangaMetaTypeInput;
};

export type SetMangaMetaPayload = {
  __typename?: 'SetMangaMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta: MangaMetaType;
};

export type SetMangaMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<SetMangaMetasItemInput>;
};

export type SetMangaMetasItemInput = {
  mangaIds: Array<Scalars['Int']['input']>;
  metas: Array<MetaInput>;
};

export type SetMangaMetasPayload = {
  __typename?: 'SetMangaMetasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  mangas: Array<MangaType>;
  metas: Array<MangaMetaType>;
};

export type SetSettingsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  settings: PartialSettingsTypeInput;
};

export type SetSettingsPayload = {
  __typename?: 'SetSettingsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  settings: SettingsType;
};

export type SetSourceMetaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  meta: SourceMetaTypeInput;
};

export type SetSourceMetaPayload = {
  __typename?: 'SetSourceMetaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  meta: SourceMetaType;
};

export type SetSourceMetasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  items: Array<SetSourceMetasItemInput>;
};

export type SetSourceMetasItemInput = {
  metas: Array<MetaInput>;
  sourceIds: Array<Scalars['LongString']['input']>;
};

export type SetSourceMetasPayload = {
  __typename?: 'SetSourceMetasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  metas: Array<SourceMetaType>;
  sources: Array<SourceType>;
};

export type Settings = {
  authMode?: Maybe<AuthMode>;
  authPassword?: Maybe<Scalars['String']['output']>;
  authUsername?: Maybe<Scalars['String']['output']>;
  autoBackupIncludeCategories?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeChapters?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeClientData?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeHistory?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeManga?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeServerSettings?: Maybe<Scalars['Boolean']['output']>;
  autoBackupIncludeTracking?: Maybe<Scalars['Boolean']['output']>;
  /** @deprecated Replaced with autoDownloadNewChaptersLimit, replace with autoDownloadNewChaptersLimit */
  autoDownloadAheadLimit?: Maybe<Scalars['Int']['output']>;
  autoDownloadIgnoreReUploads?: Maybe<Scalars['Boolean']['output']>;
  autoDownloadNewChapters?: Maybe<Scalars['Boolean']['output']>;
  autoDownloadNewChaptersLimit?: Maybe<Scalars['Int']['output']>;
  backupInterval?: Maybe<Scalars['Int']['output']>;
  backupPath?: Maybe<Scalars['String']['output']>;
  backupTTL?: Maybe<Scalars['Int']['output']>;
  backupTime?: Maybe<Scalars['String']['output']>;
  /** @deprecated Removed - prefer authMode, replace with authMode */
  basicAuthEnabled?: Maybe<Scalars['Boolean']['output']>;
  /** @deprecated Removed - prefer authPassword, replace with authPassword */
  basicAuthPassword?: Maybe<Scalars['String']['output']>;
  /** @deprecated Removed - prefer authUsername, replace with authUsername */
  basicAuthUsername?: Maybe<Scalars['String']['output']>;
  databasePassword?: Maybe<Scalars['String']['output']>;
  databaseType?: Maybe<DatabaseType>;
  databaseUrl?: Maybe<Scalars['String']['output']>;
  databaseUsername?: Maybe<Scalars['String']['output']>;
  debugLogsEnabled?: Maybe<Scalars['Boolean']['output']>;
  downloadAsCbz?: Maybe<Scalars['Boolean']['output']>;
  downloadConversions?: Maybe<Array<SettingsDownloadConversion>>;
  downloadsPath?: Maybe<Scalars['String']['output']>;
  electronPath?: Maybe<Scalars['String']['output']>;
  excludeCompleted?: Maybe<Scalars['Boolean']['output']>;
  excludeEntryWithUnreadChapters?: Maybe<Scalars['Boolean']['output']>;
  excludeNotStarted?: Maybe<Scalars['Boolean']['output']>;
  excludeUnreadChapters?: Maybe<Scalars['Boolean']['output']>;
  /** @deprecated Replaced with addExtensionStore and removeExtensionStore mutations, replace with extensionStores */
  extensionRepos?: Maybe<Array<Scalars['String']['output']>>;
  flareSolverrAsResponseFallback?: Maybe<Scalars['Boolean']['output']>;
  flareSolverrEnabled?: Maybe<Scalars['Boolean']['output']>;
  flareSolverrSessionName?: Maybe<Scalars['String']['output']>;
  flareSolverrSessionTtl?: Maybe<Scalars['Int']['output']>;
  flareSolverrTimeout?: Maybe<Scalars['Int']['output']>;
  flareSolverrUrl?: Maybe<Scalars['String']['output']>;
  globalUpdateInterval?: Maybe<Scalars['Float']['output']>;
  /** @deprecated Removed - does not do anything */
  gqlDebugLogsEnabled?: Maybe<Scalars['Boolean']['output']>;
  initialOpenInBrowserEnabled?: Maybe<Scalars['Boolean']['output']>;
  ip?: Maybe<Scalars['String']['output']>;
  jwtAudience?: Maybe<Scalars['String']['output']>;
  jwtRefreshExpiry?: Maybe<Scalars['Duration']['output']>;
  jwtTokenExpiry?: Maybe<Scalars['Duration']['output']>;
  kcefEnabled?: Maybe<Scalars['Boolean']['output']>;
  koreaderSyncChecksumMethod?: Maybe<KoreaderSyncChecksumMethod>;
  /** @deprecated Moved to preference store. Is supposed to be random and gets auto generated, replace with MOVE TO PREFERENCES */
  koreaderSyncDeviceId?: Maybe<Scalars['String']['output']>;
  koreaderSyncPercentageTolerance?: Maybe<Scalars['Float']['output']>;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncServerUrl?: Maybe<Scalars['String']['output']>;
  /** @deprecated Replaced with koreaderSyncStrategyForward and koreaderSyncStrategyBackward, replace with koreaderSyncStrategyForward, koreaderSyncStrategyBackward */
  koreaderSyncStrategy?: Maybe<KoreaderSyncLegacyStrategy>;
  koreaderSyncStrategyBackward?: Maybe<KoreaderSyncConflictStrategy>;
  koreaderSyncStrategyForward?: Maybe<KoreaderSyncConflictStrategy>;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncUserkey?: Maybe<Scalars['String']['output']>;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncUsername?: Maybe<Scalars['String']['output']>;
  localSourcePath?: Maybe<Scalars['String']['output']>;
  maxLogFileSize?: Maybe<Scalars['String']['output']>;
  maxLogFiles?: Maybe<Scalars['Int']['output']>;
  maxLogFolderSize?: Maybe<Scalars['String']['output']>;
  maxSourcesInParallel?: Maybe<Scalars['Int']['output']>;
  opdsCbzMimetype?: Maybe<CbzMediaType>;
  opdsChapterSortOrder?: Maybe<SortOrder>;
  opdsEnablePageReadProgress?: Maybe<Scalars['Boolean']['output']>;
  opdsItemsPerPage?: Maybe<Scalars['Int']['output']>;
  opdsMarkAsReadOnDownload?: Maybe<Scalars['Boolean']['output']>;
  opdsShowOnlyDownloadedChapters?: Maybe<Scalars['Boolean']['output']>;
  opdsShowOnlyUnreadChapters?: Maybe<Scalars['Boolean']['output']>;
  opdsSkipChapterMetadataFeed?: Maybe<Scalars['Boolean']['output']>;
  opdsUseBinaryFileSizes?: Maybe<Scalars['Boolean']['output']>;
  port?: Maybe<Scalars['Int']['output']>;
  serveConversions?: Maybe<Array<SettingsDownloadConversion>>;
  socksProxyEnabled?: Maybe<Scalars['Boolean']['output']>;
  socksProxyHost?: Maybe<Scalars['String']['output']>;
  socksProxyPassword?: Maybe<Scalars['String']['output']>;
  socksProxyPort?: Maybe<Scalars['String']['output']>;
  socksProxyUsername?: Maybe<Scalars['String']['output']>;
  socksProxyVersion?: Maybe<Scalars['Int']['output']>;
  syncDataCategories?: Maybe<Scalars['Boolean']['output']>;
  syncDataChapters?: Maybe<Scalars['Boolean']['output']>;
  syncDataHistory?: Maybe<Scalars['Boolean']['output']>;
  syncDataManga?: Maybe<Scalars['Boolean']['output']>;
  syncDataTracking?: Maybe<Scalars['Boolean']['output']>;
  syncInterval?: Maybe<Scalars['Duration']['output']>;
  syncYomiApiKey?: Maybe<Scalars['String']['output']>;
  syncYomiEnabled?: Maybe<Scalars['Boolean']['output']>;
  syncYomiHost?: Maybe<Scalars['String']['output']>;
  systemTrayEnabled?: Maybe<Scalars['Boolean']['output']>;
  updateMangas?: Maybe<Scalars['Boolean']['output']>;
  useHikariConnectionPool?: Maybe<Scalars['Boolean']['output']>;
  webUIChannel?: Maybe<WebUiChannel>;
  webUIFlavor?: Maybe<WebUiFlavor>;
  webUIInterface?: Maybe<WebUiInterface>;
  webUIUpdateCheckInterval?: Maybe<Scalars['Float']['output']>;
};

export type SettingsDownloadConversion = {
  callTimeout?: Maybe<Scalars['Duration']['output']>;
  compressionLevel?: Maybe<Scalars['Float']['output']>;
  connectTimeout?: Maybe<Scalars['Duration']['output']>;
  headers?: Maybe<Array<SettingsDownloadConversionHeader>>;
  mimeType: Scalars['String']['output'];
  target: Scalars['String']['output'];
};

export type SettingsDownloadConversionHeader = {
  name: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type SettingsDownloadConversionHeaderType = SettingsDownloadConversionHeader & {
  __typename?: 'SettingsDownloadConversionHeaderType';
  name: Scalars['String']['output'];
  value: Scalars['String']['output'];
};

export type SettingsDownloadConversionHeaderTypeInput = {
  name: Scalars['String']['input'];
  value: Scalars['String']['input'];
};

export type SettingsDownloadConversionType = SettingsDownloadConversion & {
  __typename?: 'SettingsDownloadConversionType';
  callTimeout?: Maybe<Scalars['Duration']['output']>;
  compressionLevel?: Maybe<Scalars['Float']['output']>;
  connectTimeout?: Maybe<Scalars['Duration']['output']>;
  headers?: Maybe<Array<SettingsDownloadConversionHeaderType>>;
  mimeType: Scalars['String']['output'];
  target: Scalars['String']['output'];
};

export type SettingsDownloadConversionTypeInput = {
  callTimeout?: InputMaybe<Scalars['Duration']['input']>;
  compressionLevel?: InputMaybe<Scalars['Float']['input']>;
  connectTimeout?: InputMaybe<Scalars['Duration']['input']>;
  headers?: InputMaybe<Array<SettingsDownloadConversionHeaderTypeInput>>;
  mimeType: Scalars['String']['input'];
  target: Scalars['String']['input'];
};

export type SettingsType = Settings & {
  __typename?: 'SettingsType';
  authMode: AuthMode;
  authPassword: Scalars['String']['output'];
  authUsername: Scalars['String']['output'];
  autoBackupIncludeCategories: Scalars['Boolean']['output'];
  autoBackupIncludeChapters: Scalars['Boolean']['output'];
  autoBackupIncludeClientData: Scalars['Boolean']['output'];
  autoBackupIncludeHistory: Scalars['Boolean']['output'];
  autoBackupIncludeManga: Scalars['Boolean']['output'];
  autoBackupIncludeServerSettings: Scalars['Boolean']['output'];
  autoBackupIncludeTracking: Scalars['Boolean']['output'];
  /** @deprecated Replaced with autoDownloadNewChaptersLimit, replace with autoDownloadNewChaptersLimit */
  autoDownloadAheadLimit: Scalars['Int']['output'];
  autoDownloadIgnoreReUploads: Scalars['Boolean']['output'];
  autoDownloadNewChapters: Scalars['Boolean']['output'];
  autoDownloadNewChaptersLimit: Scalars['Int']['output'];
  backupInterval: Scalars['Int']['output'];
  backupPath: Scalars['String']['output'];
  backupTTL: Scalars['Int']['output'];
  backupTime: Scalars['String']['output'];
  /** @deprecated Removed - prefer authMode, replace with authMode */
  basicAuthEnabled: Scalars['Boolean']['output'];
  /** @deprecated Removed - prefer authPassword, replace with authPassword */
  basicAuthPassword: Scalars['String']['output'];
  /** @deprecated Removed - prefer authUsername, replace with authUsername */
  basicAuthUsername: Scalars['String']['output'];
  databasePassword: Scalars['String']['output'];
  databaseType: DatabaseType;
  databaseUrl: Scalars['String']['output'];
  databaseUsername: Scalars['String']['output'];
  debugLogsEnabled: Scalars['Boolean']['output'];
  downloadAsCbz: Scalars['Boolean']['output'];
  downloadConversions: Array<SettingsDownloadConversionType>;
  downloadsPath: Scalars['String']['output'];
  electronPath: Scalars['String']['output'];
  excludeCompleted: Scalars['Boolean']['output'];
  excludeEntryWithUnreadChapters: Scalars['Boolean']['output'];
  excludeNotStarted: Scalars['Boolean']['output'];
  excludeUnreadChapters: Scalars['Boolean']['output'];
  /** @deprecated Replaced with addExtensionStore and removeExtensionStore mutations, replace with extensionStores */
  extensionRepos: Array<Scalars['String']['output']>;
  flareSolverrAsResponseFallback: Scalars['Boolean']['output'];
  flareSolverrEnabled: Scalars['Boolean']['output'];
  flareSolverrSessionName: Scalars['String']['output'];
  flareSolverrSessionTtl: Scalars['Int']['output'];
  flareSolverrTimeout: Scalars['Int']['output'];
  flareSolverrUrl: Scalars['String']['output'];
  globalUpdateInterval: Scalars['Float']['output'];
  /** @deprecated Removed - does not do anything */
  gqlDebugLogsEnabled: Scalars['Boolean']['output'];
  initialOpenInBrowserEnabled: Scalars['Boolean']['output'];
  ip: Scalars['String']['output'];
  jwtAudience: Scalars['String']['output'];
  jwtRefreshExpiry: Scalars['Duration']['output'];
  jwtTokenExpiry: Scalars['Duration']['output'];
  kcefEnabled: Scalars['Boolean']['output'];
  koreaderSyncChecksumMethod: KoreaderSyncChecksumMethod;
  /** @deprecated Moved to preference store. Is supposed to be random and gets auto generated, replace with MOVE TO PREFERENCES */
  koreaderSyncDeviceId: Scalars['String']['output'];
  koreaderSyncPercentageTolerance: Scalars['Float']['output'];
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncServerUrl: Scalars['String']['output'];
  /** @deprecated Replaced with koreaderSyncStrategyForward and koreaderSyncStrategyBackward, replace with koreaderSyncStrategyForward, koreaderSyncStrategyBackward */
  koreaderSyncStrategy: KoreaderSyncLegacyStrategy;
  koreaderSyncStrategyBackward: KoreaderSyncConflictStrategy;
  koreaderSyncStrategyForward: KoreaderSyncConflictStrategy;
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncUserkey: Scalars['String']['output'];
  /** @deprecated Moved to preference store. User is supposed to use a login/logout mutation, replace with MOVE TO PREFERENCES */
  koreaderSyncUsername: Scalars['String']['output'];
  localSourcePath: Scalars['String']['output'];
  maxLogFileSize: Scalars['String']['output'];
  maxLogFiles: Scalars['Int']['output'];
  maxLogFolderSize: Scalars['String']['output'];
  maxSourcesInParallel: Scalars['Int']['output'];
  opdsCbzMimetype: CbzMediaType;
  opdsChapterSortOrder: SortOrder;
  opdsEnablePageReadProgress: Scalars['Boolean']['output'];
  opdsItemsPerPage: Scalars['Int']['output'];
  opdsMarkAsReadOnDownload: Scalars['Boolean']['output'];
  opdsShowOnlyDownloadedChapters: Scalars['Boolean']['output'];
  opdsShowOnlyUnreadChapters: Scalars['Boolean']['output'];
  opdsSkipChapterMetadataFeed: Scalars['Boolean']['output'];
  opdsUseBinaryFileSizes: Scalars['Boolean']['output'];
  port: Scalars['Int']['output'];
  serveConversions: Array<SettingsDownloadConversionType>;
  socksProxyEnabled: Scalars['Boolean']['output'];
  socksProxyHost: Scalars['String']['output'];
  socksProxyPassword: Scalars['String']['output'];
  socksProxyPort: Scalars['String']['output'];
  socksProxyUsername: Scalars['String']['output'];
  socksProxyVersion: Scalars['Int']['output'];
  syncDataCategories: Scalars['Boolean']['output'];
  syncDataChapters: Scalars['Boolean']['output'];
  syncDataHistory: Scalars['Boolean']['output'];
  syncDataManga: Scalars['Boolean']['output'];
  syncDataTracking: Scalars['Boolean']['output'];
  syncInterval: Scalars['Duration']['output'];
  syncYomiApiKey: Scalars['String']['output'];
  syncYomiEnabled: Scalars['Boolean']['output'];
  syncYomiHost: Scalars['String']['output'];
  systemTrayEnabled: Scalars['Boolean']['output'];
  updateMangas: Scalars['Boolean']['output'];
  useHikariConnectionPool: Scalars['Boolean']['output'];
  webUIChannel: WebUiChannel;
  webUIFlavor: WebUiFlavor;
  webUIInterface: WebUiInterface;
  webUIUpdateCheckInterval: Scalars['Float']['output'];
};

export type SortFilter = {
  __typename?: 'SortFilter';
  default?: Maybe<SortSelection>;
  name: Scalars['String']['output'];
  values: Array<Scalars['String']['output']>;
};

export enum SortOrder {
  Asc = 'ASC',
  AscNullsFirst = 'ASC_NULLS_FIRST',
  AscNullsLast = 'ASC_NULLS_LAST',
  Desc = 'DESC',
  DescNullsFirst = 'DESC_NULLS_FIRST',
  DescNullsLast = 'DESC_NULLS_LAST'
}

export type SortSelection = {
  __typename?: 'SortSelection';
  ascending: Scalars['Boolean']['output'];
  index: Scalars['Int']['output'];
};

export type SortSelectionInput = {
  ascending: Scalars['Boolean']['input'];
  index: Scalars['Int']['input'];
};

export type SourceConditionInput = {
  contentWarning?: InputMaybe<ContentWarning>;
  id?: InputMaybe<Scalars['LongString']['input']>;
  lang?: InputMaybe<Scalars['String']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type SourceEdge = Edge & {
  __typename?: 'SourceEdge';
  cursor: Scalars['Cursor']['output'];
  node: SourceType;
};

export type SourceFilterInput = {
  and?: InputMaybe<Array<SourceFilterInput>>;
  contentWarning?: InputMaybe<ContentWarningFilterInput>;
  id?: InputMaybe<LongFilterInput>;
  lang?: InputMaybe<StringFilterInput>;
  name?: InputMaybe<StringFilterInput>;
  not?: InputMaybe<SourceFilterInput>;
  or?: InputMaybe<Array<SourceFilterInput>>;
};

export type SourceMetaType = MetaType & {
  __typename?: 'SourceMetaType';
  key: Scalars['String']['output'];
  source: SourceType;
  sourceId: Scalars['LongString']['output'];
  value: Scalars['String']['output'];
};

export type SourceMetaTypeInput = {
  key: Scalars['String']['input'];
  sourceId: Scalars['LongString']['input'];
  value: Scalars['String']['input'];
};

export type SourceNodeList = NodeList & {
  __typename?: 'SourceNodeList';
  edges: Array<SourceEdge>;
  nodes: Array<SourceType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum SourceOrderBy {
  Id = 'ID',
  Lang = 'LANG',
  Name = 'NAME'
}

export type SourceOrderInput = {
  by: SourceOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type SourcePreferenceChangeInput = {
  checkBoxState?: InputMaybe<Scalars['Boolean']['input']>;
  editTextState?: InputMaybe<Scalars['String']['input']>;
  listState?: InputMaybe<Scalars['String']['input']>;
  multiSelectState?: InputMaybe<Array<Scalars['String']['input']>>;
  position: Scalars['Int']['input'];
  switchState?: InputMaybe<Scalars['Boolean']['input']>;
};

export type SourceType = {
  __typename?: 'SourceType';
  /** @deprecated , replace with homeUrl */
  baseUrl?: Maybe<Scalars['String']['output']>;
  contentWarning: ContentWarning;
  displayName: Scalars['String']['output'];
  extension: ExtensionType;
  filters: Array<Filter>;
  homeUrl?: Maybe<Scalars['String']['output']>;
  iconUrl: Scalars['String']['output'];
  id: Scalars['LongString']['output'];
  isConfigurable: Scalars['Boolean']['output'];
  /** @deprecated , replace with contentWarning */
  isNsfw: Scalars['Boolean']['output'];
  lang: Scalars['String']['output'];
  manga: MangaNodeList;
  meta: Array<SourceMetaType>;
  name: Scalars['String']['output'];
  preferences: Array<Preference>;
  supportsLatest: Scalars['Boolean']['output'];
};

export type StartDownloaderInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type StartDownloaderPayload = {
  __typename?: 'StartDownloaderPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type StartSyncInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type StartSyncPayload = {
  __typename?: 'StartSyncPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  result: StartSyncResult;
};

export enum StartSyncResult {
  Success = 'SUCCESS',
  SyncDisabled = 'SYNC_DISABLED',
  SyncInProgress = 'SYNC_IN_PROGRESS'
}

export type StopDownloaderInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type StopDownloaderPayload = {
  __typename?: 'StopDownloaderPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  downloadStatus: DownloadStatus;
};

export type StringFilterInput = {
  distinctFrom?: InputMaybe<Scalars['String']['input']>;
  distinctFromAll?: InputMaybe<Array<Scalars['String']['input']>>;
  distinctFromAny?: InputMaybe<Array<Scalars['String']['input']>>;
  distinctFromInsensitive?: InputMaybe<Scalars['String']['input']>;
  distinctFromInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  distinctFromInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  endsWith?: InputMaybe<Scalars['String']['input']>;
  endsWithAll?: InputMaybe<Array<Scalars['String']['input']>>;
  endsWithAny?: InputMaybe<Array<Scalars['String']['input']>>;
  endsWithInsensitive?: InputMaybe<Scalars['String']['input']>;
  endsWithInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  endsWithInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  equalTo?: InputMaybe<Scalars['String']['input']>;
  greaterThan?: InputMaybe<Scalars['String']['input']>;
  greaterThanInsensitive?: InputMaybe<Scalars['String']['input']>;
  greaterThanOrEqualTo?: InputMaybe<Scalars['String']['input']>;
  greaterThanOrEqualToInsensitive?: InputMaybe<Scalars['String']['input']>;
  in?: InputMaybe<Array<Scalars['String']['input']>>;
  inInsensitive?: InputMaybe<Array<Scalars['String']['input']>>;
  includes?: InputMaybe<Scalars['String']['input']>;
  includesAll?: InputMaybe<Array<Scalars['String']['input']>>;
  includesAny?: InputMaybe<Array<Scalars['String']['input']>>;
  includesInsensitive?: InputMaybe<Scalars['String']['input']>;
  includesInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  includesInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  isNull?: InputMaybe<Scalars['Boolean']['input']>;
  lessThan?: InputMaybe<Scalars['String']['input']>;
  lessThanInsensitive?: InputMaybe<Scalars['String']['input']>;
  lessThanOrEqualTo?: InputMaybe<Scalars['String']['input']>;
  lessThanOrEqualToInsensitive?: InputMaybe<Scalars['String']['input']>;
  like?: InputMaybe<Scalars['String']['input']>;
  likeAll?: InputMaybe<Array<Scalars['String']['input']>>;
  likeAny?: InputMaybe<Array<Scalars['String']['input']>>;
  likeInsensitive?: InputMaybe<Scalars['String']['input']>;
  likeInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  likeInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notDistinctFrom?: InputMaybe<Scalars['String']['input']>;
  notDistinctFromInsensitive?: InputMaybe<Scalars['String']['input']>;
  notEndsWith?: InputMaybe<Scalars['String']['input']>;
  notEndsWithAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notEndsWithAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notEndsWithInsensitive?: InputMaybe<Scalars['String']['input']>;
  notEndsWithInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notEndsWithInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notEqualTo?: InputMaybe<Scalars['String']['input']>;
  notEqualToAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notEqualToAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notIn?: InputMaybe<Array<Scalars['String']['input']>>;
  notInInsensitive?: InputMaybe<Array<Scalars['String']['input']>>;
  notIncludes?: InputMaybe<Scalars['String']['input']>;
  notIncludesAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notIncludesAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notIncludesInsensitive?: InputMaybe<Scalars['String']['input']>;
  notIncludesInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notIncludesInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notLike?: InputMaybe<Scalars['String']['input']>;
  notLikeAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notLikeAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notLikeInsensitive?: InputMaybe<Scalars['String']['input']>;
  notLikeInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notLikeInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notStartsWith?: InputMaybe<Scalars['String']['input']>;
  notStartsWithAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notStartsWithAny?: InputMaybe<Array<Scalars['String']['input']>>;
  notStartsWithInsensitive?: InputMaybe<Scalars['String']['input']>;
  notStartsWithInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  notStartsWithInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
  startsWith?: InputMaybe<Scalars['String']['input']>;
  startsWithAll?: InputMaybe<Array<Scalars['String']['input']>>;
  startsWithAny?: InputMaybe<Array<Scalars['String']['input']>>;
  startsWithInsensitive?: InputMaybe<Scalars['String']['input']>;
  startsWithInsensitiveAll?: InputMaybe<Array<Scalars['String']['input']>>;
  startsWithInsensitiveAny?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type Subscription = {
  __typename?: 'Subscription';
  /** @deprecated Replaced with downloadStatusChanged, replace with downloadStatusChanged(input) */
  downloadChanged: DownloadStatus;
  downloadStatusChanged: DownloadUpdates;
  libraryUpdateStatusChanged: UpdaterUpdates;
  syncStatusChanged: SyncStatus;
  /** @deprecated Replaced with updates, replace with updates(input) */
  updateStatusChanged: UpdateStatus;
  webUIUpdateStatusChange: WebUiUpdateStatus;
};


export type SubscriptionDownloadStatusChangedArgs = {
  input: DownloadChangedInput;
};


export type SubscriptionLibraryUpdateStatusChangedArgs = {
  input: LibraryUpdateStatusChangedInput;
};

export type SwitchPreference = {
  __typename?: 'SwitchPreference';
  currentValue?: Maybe<Scalars['Boolean']['output']>;
  default: Scalars['Boolean']['output'];
  enabled: Scalars['Boolean']['output'];
  key?: Maybe<Scalars['String']['output']>;
  summary?: Maybe<Scalars['String']['output']>;
  title?: Maybe<Scalars['String']['output']>;
  visible: Scalars['Boolean']['output'];
};

export type SyncConflictInfoType = {
  __typename?: 'SyncConflictInfoType';
  deviceName: Scalars['String']['output'];
  remotePage: Scalars['Int']['output'];
};

export enum SyncState {
  CreatingBackup = 'CREATING_BACKUP',
  Downloading = 'DOWNLOADING',
  Error = 'ERROR',
  Merging = 'MERGING',
  Restoring = 'RESTORING',
  Started = 'STARTED',
  Success = 'SUCCESS',
  Uploading = 'UPLOADING'
}

export type SyncStatus = {
  __typename?: 'SyncStatus';
  backupRestoreId?: Maybe<Scalars['String']['output']>;
  endDate?: Maybe<Scalars['LongString']['output']>;
  errorMessage?: Maybe<Scalars['String']['output']>;
  startDate: Scalars['LongString']['output'];
  state: SyncState;
};

export type TextFilter = {
  __typename?: 'TextFilter';
  default: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type TrackProgressInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  mangaId: Scalars['Int']['input'];
};

export type TrackProgressPayload = {
  __typename?: 'TrackProgressPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  trackRecords: Array<TrackRecordType>;
};

export type TrackRecordConditionInput = {
  finishDate?: InputMaybe<Scalars['LongString']['input']>;
  id?: InputMaybe<Scalars['Int']['input']>;
  lastChapterRead?: InputMaybe<Scalars['Float']['input']>;
  libraryId?: InputMaybe<Scalars['LongString']['input']>;
  mangaId?: InputMaybe<Scalars['Int']['input']>;
  private?: InputMaybe<Scalars['Boolean']['input']>;
  remoteId?: InputMaybe<Scalars['LongString']['input']>;
  remoteUrl?: InputMaybe<Scalars['String']['input']>;
  score?: InputMaybe<Scalars['Float']['input']>;
  startDate?: InputMaybe<Scalars['LongString']['input']>;
  status?: InputMaybe<Scalars['Int']['input']>;
  title?: InputMaybe<Scalars['String']['input']>;
  totalChapters?: InputMaybe<Scalars['Int']['input']>;
  trackerId?: InputMaybe<Scalars['Int']['input']>;
};

export type TrackRecordEdge = Edge & {
  __typename?: 'TrackRecordEdge';
  cursor: Scalars['Cursor']['output'];
  node: TrackRecordType;
};

export type TrackRecordFilterInput = {
  and?: InputMaybe<Array<TrackRecordFilterInput>>;
  finishDate?: InputMaybe<LongFilterInput>;
  id?: InputMaybe<IntFilterInput>;
  lastChapterRead?: InputMaybe<DoubleFilterInput>;
  libraryId?: InputMaybe<LongFilterInput>;
  mangaId?: InputMaybe<IntFilterInput>;
  not?: InputMaybe<TrackRecordFilterInput>;
  or?: InputMaybe<Array<TrackRecordFilterInput>>;
  private?: InputMaybe<BooleanFilterInput>;
  remoteId?: InputMaybe<LongFilterInput>;
  remoteUrl?: InputMaybe<StringFilterInput>;
  score?: InputMaybe<DoubleFilterInput>;
  startDate?: InputMaybe<LongFilterInput>;
  status?: InputMaybe<IntFilterInput>;
  title?: InputMaybe<StringFilterInput>;
  totalChapters?: InputMaybe<IntFilterInput>;
  trackerId?: InputMaybe<IntFilterInput>;
};

export type TrackRecordNodeList = NodeList & {
  __typename?: 'TrackRecordNodeList';
  edges: Array<TrackRecordEdge>;
  nodes: Array<TrackRecordType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum TrackRecordOrderBy {
  FinishDate = 'FINISH_DATE',
  Id = 'ID',
  LastChapterRead = 'LAST_CHAPTER_READ',
  MangaId = 'MANGA_ID',
  Private = 'PRIVATE',
  RemoteId = 'REMOTE_ID',
  Score = 'SCORE',
  StartDate = 'START_DATE',
  Title = 'TITLE',
  TotalChapters = 'TOTAL_CHAPTERS',
  TrackerId = 'TRACKER_ID'
}

export type TrackRecordOrderInput = {
  by: TrackRecordOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type TrackRecordType = {
  __typename?: 'TrackRecordType';
  displayScore: Scalars['String']['output'];
  finishDate: Scalars['LongString']['output'];
  id: Scalars['Int']['output'];
  lastChapterRead: Scalars['Float']['output'];
  libraryId?: Maybe<Scalars['LongString']['output']>;
  manga: MangaType;
  mangaId: Scalars['Int']['output'];
  private: Scalars['Boolean']['output'];
  remoteId: Scalars['LongString']['output'];
  remoteUrl: Scalars['String']['output'];
  score: Scalars['Float']['output'];
  startDate: Scalars['LongString']['output'];
  status: Scalars['Int']['output'];
  title: Scalars['String']['output'];
  totalChapters: Scalars['Int']['output'];
  tracker: TrackerType;
  trackerId: Scalars['Int']['output'];
};

export type TrackSearchType = {
  __typename?: 'TrackSearchType';
  coverUrl: Scalars['String']['output'];
  displayScore: Scalars['String']['output'];
  finishedReadingDate: Scalars['LongString']['output'];
  id: Scalars['Int']['output'];
  lastChapterRead: Scalars['Float']['output'];
  libraryId?: Maybe<Scalars['LongString']['output']>;
  private: Scalars['Boolean']['output'];
  publishingStatus: Scalars['String']['output'];
  publishingType: Scalars['String']['output'];
  remoteId: Scalars['LongString']['output'];
  score: Scalars['Float']['output'];
  startDate: Scalars['String']['output'];
  startedReadingDate: Scalars['LongString']['output'];
  status: Scalars['Int']['output'];
  summary: Scalars['String']['output'];
  title: Scalars['String']['output'];
  totalChapters: Scalars['Int']['output'];
  tracker: TrackerType;
  trackerId: Scalars['Int']['output'];
  trackingUrl: Scalars['String']['output'];
};

export type TrackStatusType = {
  __typename?: 'TrackStatusType';
  name: Scalars['String']['output'];
  value: Scalars['Int']['output'];
};

export type TrackerConditionInput = {
  icon?: InputMaybe<Scalars['String']['input']>;
  id?: InputMaybe<Scalars['Int']['input']>;
  isLoggedIn?: InputMaybe<Scalars['Boolean']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type TrackerEdge = Edge & {
  __typename?: 'TrackerEdge';
  cursor: Scalars['Cursor']['output'];
  node: TrackerType;
};

export type TrackerNodeList = NodeList & {
  __typename?: 'TrackerNodeList';
  edges: Array<TrackerEdge>;
  nodes: Array<TrackerType>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export enum TrackerOrderBy {
  Id = 'ID',
  IsLoggedIn = 'IS_LOGGED_IN',
  Name = 'NAME'
}

export type TrackerOrderInput = {
  by: TrackerOrderBy;
  byType?: InputMaybe<SortOrder>;
};

export type TrackerType = {
  __typename?: 'TrackerType';
  authUrl?: Maybe<Scalars['String']['output']>;
  icon: Scalars['String']['output'];
  id: Scalars['Int']['output'];
  isLoggedIn: Scalars['Boolean']['output'];
  isTokenExpired: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  scores: Array<Scalars['String']['output']>;
  statuses: Array<TrackStatusType>;
  supportsPrivateTracking: Scalars['Boolean']['output'];
  supportsReadingDates: Scalars['Boolean']['output'];
  supportsTrackDeletion: Scalars['Boolean']['output'];
  trackRecords: TrackRecordNodeList;
};

export enum TriState {
  Exclude = 'EXCLUDE',
  Ignore = 'IGNORE',
  Include = 'INCLUDE'
}

export type TriStateFilter = {
  __typename?: 'TriStateFilter';
  default: TriState;
  name: Scalars['String']['output'];
};

export type UnbindTrackInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  deleteRemoteTrack?: InputMaybe<Scalars['Boolean']['input']>;
  recordId: Scalars['Int']['input'];
};

export type UnbindTrackPayload = {
  __typename?: 'UnbindTrackPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  trackRecord?: Maybe<TrackRecordType>;
};

export type UpdateCategoriesInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
  patch: UpdateCategoryPatchInput;
};

export type UpdateCategoriesPayload = {
  __typename?: 'UpdateCategoriesPayload';
  categories: Array<CategoryType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type UpdateCategoryInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
  patch: UpdateCategoryPatchInput;
};

export type UpdateCategoryMangaInput = {
  categories: Array<Scalars['Int']['input']>;
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCategoryMangaPayload = {
  __typename?: 'UpdateCategoryMangaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  updateStatus: UpdateStatus;
};

export type UpdateCategoryOrderInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
  position: Scalars['Int']['input'];
};

export type UpdateCategoryOrderPayload = {
  __typename?: 'UpdateCategoryOrderPayload';
  categories: Array<CategoryType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type UpdateCategoryPatchInput = {
  default?: InputMaybe<Scalars['Boolean']['input']>;
  includeInDownload?: InputMaybe<IncludeOrExclude>;
  includeInUpdate?: InputMaybe<IncludeOrExclude>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateCategoryPayload = {
  __typename?: 'UpdateCategoryPayload';
  category: CategoryType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type UpdateChapterInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
  patch: UpdateChapterPatchInput;
};

export type UpdateChapterPatchInput = {
  isBookmarked?: InputMaybe<Scalars['Boolean']['input']>;
  isRead?: InputMaybe<Scalars['Boolean']['input']>;
  lastPageRead?: InputMaybe<Scalars['Int']['input']>;
};

export type UpdateChapterPayload = {
  __typename?: 'UpdateChapterPayload';
  chapter: ChapterType;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type UpdateChaptersInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
  patch: UpdateChapterPatchInput;
};

export type UpdateChaptersPayload = {
  __typename?: 'UpdateChaptersPayload';
  chapters: Array<ChapterType>;
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export type UpdateExtensionInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['String']['input'];
  patch: UpdateExtensionPatchInput;
};

export type UpdateExtensionPatchInput = {
  install?: InputMaybe<Scalars['Boolean']['input']>;
  uninstall?: InputMaybe<Scalars['Boolean']['input']>;
  update?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpdateExtensionPayload = {
  __typename?: 'UpdateExtensionPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  extension?: Maybe<ExtensionType>;
};

export type UpdateExtensionsInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['String']['input']>;
  patch: UpdateExtensionPatchInput;
};

export type UpdateExtensionsPayload = {
  __typename?: 'UpdateExtensionsPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  extensions: Array<ExtensionType>;
};

export type UpdateLibraryInput = {
  categories?: InputMaybe<Array<Scalars['Int']['input']>>;
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateLibraryMangaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateLibraryMangaPayload = {
  __typename?: 'UpdateLibraryMangaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  updateStatus: UpdateStatus;
};

export type UpdateLibraryPayload = {
  __typename?: 'UpdateLibraryPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  updateStatus: LibraryUpdateStatus;
};

export type UpdateMangaCategoriesInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
  patch: UpdateMangaCategoriesPatchInput;
};

export type UpdateMangaCategoriesPatchInput = {
  addToCategories?: InputMaybe<Array<Scalars['Int']['input']>>;
  clearCategories?: InputMaybe<Scalars['Boolean']['input']>;
  removeFromCategories?: InputMaybe<Array<Scalars['Int']['input']>>;
};

export type UpdateMangaCategoriesPayload = {
  __typename?: 'UpdateMangaCategoriesPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  manga: MangaType;
};

export type UpdateMangaInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['Int']['input'];
  patch: UpdateMangaPatchInput;
};

export type UpdateMangaPatchInput = {
  inLibrary?: InputMaybe<Scalars['Boolean']['input']>;
};

export type UpdateMangaPayload = {
  __typename?: 'UpdateMangaPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  manga: MangaType;
};

export type UpdateMangasCategoriesInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
  patch: UpdateMangaCategoriesPatchInput;
};

export type UpdateMangasCategoriesPayload = {
  __typename?: 'UpdateMangasCategoriesPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  mangas: Array<MangaType>;
};

export type UpdateMangasInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  ids: Array<Scalars['Int']['input']>;
  patch: UpdateMangaPatchInput;
};

export type UpdateMangasPayload = {
  __typename?: 'UpdateMangasPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  mangas: Array<MangaType>;
};

export type UpdateSourcePreferenceInput = {
  change: SourcePreferenceChangeInput;
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  source: Scalars['LongString']['input'];
};

export type UpdateSourcePreferencePayload = {
  __typename?: 'UpdateSourcePreferencePayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  preferences: Array<Preference>;
  source: SourceType;
};

export enum UpdateState {
  Downloading = 'DOWNLOADING',
  Error = 'ERROR',
  Finished = 'FINISHED',
  Idle = 'IDLE'
}

export type UpdateStatus = {
  __typename?: 'UpdateStatus';
  completeJobs: UpdateStatusType;
  failedJobs: UpdateStatusType;
  isRunning: Scalars['Boolean']['output'];
  pendingJobs: UpdateStatusType;
  runningJobs: UpdateStatusType;
  skippedCategories: UpdateStatusCategoryType;
  skippedJobs: UpdateStatusType;
  updatingCategories: UpdateStatusCategoryType;
};

export type UpdateStatusCategoryType = {
  __typename?: 'UpdateStatusCategoryType';
  categories: CategoryNodeList;
};

export type UpdateStatusType = {
  __typename?: 'UpdateStatusType';
  mangas: MangaNodeList;
};

export type UpdateStopInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type UpdateStopPayload = {
  __typename?: 'UpdateStopPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
};

export enum UpdateStrategy {
  AlwaysUpdate = 'ALWAYS_UPDATE',
  OnlyFetchOnce = 'ONLY_FETCH_ONCE'
}

export type UpdateTrackInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
  finishDate?: InputMaybe<Scalars['LongString']['input']>;
  lastChapterRead?: InputMaybe<Scalars['Float']['input']>;
  private?: InputMaybe<Scalars['Boolean']['input']>;
  recordId: Scalars['Int']['input'];
  scoreString?: InputMaybe<Scalars['String']['input']>;
  startDate?: InputMaybe<Scalars['LongString']['input']>;
  status?: InputMaybe<Scalars['Int']['input']>;
};

export type UpdateTrackPayload = {
  __typename?: 'UpdateTrackPayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  trackRecord?: Maybe<TrackRecordType>;
};

export type UpdaterJobsInfoType = {
  __typename?: 'UpdaterJobsInfoType';
  finishedJobs: Scalars['Int']['output'];
  isRunning: Scalars['Boolean']['output'];
  skippedCategoriesCount: Scalars['Int']['output'];
  skippedMangasCount: Scalars['Int']['output'];
  totalJobs: Scalars['Int']['output'];
};

export type UpdaterUpdates = {
  __typename?: 'UpdaterUpdates';
  categoryUpdates: Array<CategoryUpdateType>;
  initial?: Maybe<LibraryUpdateStatus>;
  jobsInfo: UpdaterJobsInfoType;
  mangaUpdates: Array<MangaUpdateType>;
  omittedUpdates: Scalars['Boolean']['output'];
};

export type ValidateBackupInput = {
  backup: Scalars['Upload']['input'];
};

export type ValidateBackupResult = {
  __typename?: 'ValidateBackupResult';
  missingSources: Array<ValidateBackupSource>;
  missingTrackers: Array<ValidateBackupTracker>;
};

export type ValidateBackupSource = {
  __typename?: 'ValidateBackupSource';
  id: Scalars['LongString']['output'];
  name: Scalars['String']['output'];
};

export type ValidateBackupTracker = {
  __typename?: 'ValidateBackupTracker';
  name: Scalars['String']['output'];
};

export enum WebUiChannel {
  Bundled = 'BUNDLED',
  Preview = 'PREVIEW',
  Stable = 'STABLE'
}

export enum WebUiFlavor {
  Custom = 'CUSTOM',
  Vui = 'VUI',
  Webui = 'WEBUI'
}

export enum WebUiInterface {
  Browser = 'BROWSER',
  Electron = 'ELECTRON'
}

export type WebUiUpdateCheck = {
  __typename?: 'WebUIUpdateCheck';
  channel: WebUiChannel;
  tag: Scalars['String']['output'];
  updateAvailable: Scalars['Boolean']['output'];
};

export type WebUiUpdateInfo = {
  __typename?: 'WebUIUpdateInfo';
  channel: WebUiChannel;
  tag: Scalars['String']['output'];
};

export type WebUiUpdateInput = {
  clientMutationId?: InputMaybe<Scalars['String']['input']>;
};

export type WebUiUpdatePayload = {
  __typename?: 'WebUIUpdatePayload';
  clientMutationId?: Maybe<Scalars['String']['output']>;
  updateStatus: WebUiUpdateStatus;
};

export type WebUiUpdateStatus = {
  __typename?: 'WebUIUpdateStatus';
  info: WebUiUpdateInfo;
  progress: Scalars['Int']['output'];
  state: UpdateState;
};

export type AddExtensionStoreInput = {
  clientMutationId?: string | null | undefined;
  indexUrl: string;
};

export type AuthMode =
  | 'BASIC_AUTH'
  | 'NONE'
  | 'SIMPLE_LOGIN'
  | 'UI_LOGIN';

export type BackupRestoreState =
  | 'FAILURE'
  | 'IDLE'
  | 'RESTORING_CATEGORIES'
  | 'RESTORING_MANGA'
  | 'RESTORING_META'
  | 'RESTORING_SETTINGS'
  | 'SUCCESS';

export type BindTrackInput = {
  clientMutationId?: string | null | undefined;
  mangaId: number;
  private?: boolean | null | undefined;
  remoteId: unknown;
  trackerId: number;
};

export type BooleanFilterInput = {
  distinctFrom?: boolean | null | undefined;
  distinctFromAll?: Array<boolean> | null | undefined;
  distinctFromAny?: Array<boolean> | null | undefined;
  equalTo?: boolean | null | undefined;
  greaterThan?: boolean | null | undefined;
  greaterThanOrEqualTo?: boolean | null | undefined;
  in?: Array<boolean> | null | undefined;
  isNull?: boolean | null | undefined;
  lessThan?: boolean | null | undefined;
  lessThanOrEqualTo?: boolean | null | undefined;
  notDistinctFrom?: boolean | null | undefined;
  notEqualTo?: boolean | null | undefined;
  notEqualToAll?: Array<boolean> | null | undefined;
  notEqualToAny?: Array<boolean> | null | undefined;
  notIn?: Array<boolean> | null | undefined;
};

export type CbzMediaType =
  | 'COMPATIBLE'
  | 'LEGACY'
  | 'MODERN';

export type ChapterFilterInput = {
  and?: Array<ChapterFilterInput> | null | undefined;
  chapterNumber?: DoubleFilterInput | null | undefined;
  fetchedAt?: LongFilterInput | null | undefined;
  id?: IntFilterInput | null | undefined;
  inLibrary?: BooleanFilterInput | null | undefined;
  isBookmarked?: BooleanFilterInput | null | undefined;
  isDownloaded?: BooleanFilterInput | null | undefined;
  isRead?: BooleanFilterInput | null | undefined;
  lastPageRead?: IntFilterInput | null | undefined;
  lastReadAt?: LongFilterInput | null | undefined;
  mangaId?: IntFilterInput | null | undefined;
  name?: StringFilterInput | null | undefined;
  not?: ChapterFilterInput | null | undefined;
  or?: Array<ChapterFilterInput> | null | undefined;
  pageCount?: IntFilterInput | null | undefined;
  realUrl?: StringFilterInput | null | undefined;
  scanlator?: StringFilterInput | null | undefined;
  sourceOrder?: IntFilterInput | null | undefined;
  uploadDate?: LongFilterInput | null | undefined;
  url?: StringFilterInput | null | undefined;
};

export type ChapterOrderBy =
  | 'CHAPTER_NUMBER'
  | 'FETCHED_AT'
  | 'ID'
  | 'LAST_READ_AT'
  | 'NAME'
  | 'SOURCE_ORDER'
  | 'UPLOAD_DATE';

export type ChapterOrderInput = {
  by: ChapterOrderBy;
  byType?: SortOrder | null | undefined;
};

export type ClearCachedImagesInput = {
  cachedPages?: boolean | null | undefined;
  cachedThumbnails?: boolean | null | undefined;
  clientMutationId?: string | null | undefined;
  downloadedThumbnails?: boolean | null | undefined;
};

export type ClearDownloaderInput = {
  clientMutationId?: string | null | undefined;
};

export type ContentWarning =
  | 'MIXED'
  | 'NSFW'
  | 'SAFE';

export type CreateBackupInput = {
  clientMutationId?: string | null | undefined;
  flags?: PartialBackupFlagsInput | null | undefined;
};

export type CreateCategoryInput = {
  clientMutationId?: string | null | undefined;
  default?: boolean | null | undefined;
  includeInDownload?: IncludeOrExclude | null | undefined;
  includeInUpdate?: IncludeOrExclude | null | undefined;
  name: string;
  order?: number | null | undefined;
};

export type DatabaseType =
  | 'H2'
  | 'POSTGRESQL';

export type DeleteCategoryInput = {
  categoryId: number;
  clientMutationId?: string | null | undefined;
};

export type DeleteDownloadedChapterInput = {
  clientMutationId?: string | null | undefined;
  id: number;
};

export type DequeueChapterDownloadInput = {
  clientMutationId?: string | null | undefined;
  id: number;
};

export type DoubleFilterInput = {
  distinctFrom?: number | null | undefined;
  distinctFromAll?: Array<number> | null | undefined;
  distinctFromAny?: Array<number> | null | undefined;
  equalTo?: number | null | undefined;
  greaterThan?: number | null | undefined;
  greaterThanOrEqualTo?: number | null | undefined;
  in?: Array<number> | null | undefined;
  isNull?: boolean | null | undefined;
  lessThan?: number | null | undefined;
  lessThanOrEqualTo?: number | null | undefined;
  notDistinctFrom?: number | null | undefined;
  notEqualTo?: number | null | undefined;
  notEqualToAll?: Array<number> | null | undefined;
  notEqualToAny?: Array<number> | null | undefined;
  notIn?: Array<number> | null | undefined;
};

export type DownloadState =
  | 'DOWNLOADING'
  | 'ERROR'
  | 'FINISHED'
  | 'QUEUED';

export type DownloaderState =
  | 'STARTED'
  | 'STOPPED';

export type EnqueueChapterDownloadInput = {
  clientMutationId?: string | null | undefined;
  id: number;
};

export type FetchChapterPagesInput = {
  chapterId: number;
  clientMutationId?: string | null | undefined;
  format?: string | null | undefined;
};

export type FetchExtensionsInput = {
  clientMutationId?: string | null | undefined;
};

export type FetchMangaAndChaptersInput = {
  clientMutationId?: string | null | undefined;
  fetchChapters: boolean;
  fetchManga: boolean;
  id: number;
};

export type FetchMangaInput = {
  clientMutationId?: string | null | undefined;
  id: number;
};

export type FetchSourceMangaInput = {
  clientMutationId?: string | null | undefined;
  filters?: Array<FilterChangeInput> | null | undefined;
  page: number;
  query?: string | null | undefined;
  source: unknown;
  type: FetchSourceMangaType;
};

export type FetchSourceMangaType =
  | 'LATEST'
  | 'POPULAR'
  | 'SEARCH';

export type FetchTrackInput = {
  clientMutationId?: string | null | undefined;
  recordId: number;
};

export type FilterChangeInput = {
  checkBoxState?: boolean | null | undefined;
  groupChange?: FilterChangeInput | null | undefined;
  position: number;
  selectState?: number | null | undefined;
  sortState?: SortSelectionInput | null | undefined;
  textState?: string | null | undefined;
  triState?: TriState | null | undefined;
};

export type IncludeOrExclude =
  | 'EXCLUDE'
  | 'INCLUDE'
  | 'UNSET';

export type IntFilterInput = {
  distinctFrom?: number | null | undefined;
  distinctFromAll?: Array<number> | null | undefined;
  distinctFromAny?: Array<number> | null | undefined;
  equalTo?: number | null | undefined;
  greaterThan?: number | null | undefined;
  greaterThanOrEqualTo?: number | null | undefined;
  in?: Array<number> | null | undefined;
  isNull?: boolean | null | undefined;
  lessThan?: number | null | undefined;
  lessThanOrEqualTo?: number | null | undefined;
  notDistinctFrom?: number | null | undefined;
  notEqualTo?: number | null | undefined;
  notEqualToAll?: Array<number> | null | undefined;
  notEqualToAny?: Array<number> | null | undefined;
  notIn?: Array<number> | null | undefined;
};

export type KoreaderSyncChecksumMethod =
  | 'BINARY'
  | 'FILENAME';

export type KoreaderSyncConflictStrategy =
  | 'DISABLED'
  | 'KEEP_LOCAL'
  | 'KEEP_REMOTE'
  | 'PROMPT';

export type LogoutTrackerInput = {
  clientMutationId?: string | null | undefined;
  trackerId: number;
};

export type LongFilterInput = {
  distinctFrom?: unknown;
  distinctFromAll?: Array<unknown> | null | undefined;
  distinctFromAny?: Array<unknown> | null | undefined;
  equalTo?: unknown;
  greaterThan?: unknown;
  greaterThanOrEqualTo?: unknown;
  in?: Array<unknown> | null | undefined;
  isNull?: boolean | null | undefined;
  lessThan?: unknown;
  lessThanOrEqualTo?: unknown;
  notDistinctFrom?: unknown;
  notEqualTo?: unknown;
  notEqualToAll?: Array<unknown> | null | undefined;
  notEqualToAny?: Array<unknown> | null | undefined;
  notIn?: Array<unknown> | null | undefined;
};

export type MangaFilterInput = {
  and?: Array<MangaFilterInput> | null | undefined;
  artist?: StringFilterInput | null | undefined;
  author?: StringFilterInput | null | undefined;
  categoryId?: IntFilterInput | null | undefined;
  chaptersLastFetchedAt?: LongFilterInput | null | undefined;
  description?: StringFilterInput | null | undefined;
  genre?: StringFilterInput | null | undefined;
  id?: IntFilterInput | null | undefined;
  inLibrary?: BooleanFilterInput | null | undefined;
  inLibraryAt?: LongFilterInput | null | undefined;
  initialized?: BooleanFilterInput | null | undefined;
  lastFetchedAt?: LongFilterInput | null | undefined;
  not?: MangaFilterInput | null | undefined;
  or?: Array<MangaFilterInput> | null | undefined;
  realUrl?: StringFilterInput | null | undefined;
  sourceId?: LongFilterInput | null | undefined;
  status?: MangaStatusFilterInput | null | undefined;
  thumbnailUrl?: StringFilterInput | null | undefined;
  title?: StringFilterInput | null | undefined;
  url?: StringFilterInput | null | undefined;
};

export type MangaMetaTypeInput = {
  key: string;
  mangaId: number;
  value: string;
};

export type MangaStatus =
  | 'CANCELLED'
  | 'COMPLETED'
  | 'LICENSED'
  | 'ONGOING'
  | 'ON_HIATUS'
  | 'PUBLISHING_FINISHED'
  | 'UNKNOWN';

export type MangaStatusFilterInput = {
  distinctFrom?: MangaStatus | null | undefined;
  distinctFromAll?: Array<MangaStatus> | null | undefined;
  distinctFromAny?: Array<MangaStatus> | null | undefined;
  equalTo?: MangaStatus | null | undefined;
  greaterThan?: MangaStatus | null | undefined;
  greaterThanOrEqualTo?: MangaStatus | null | undefined;
  in?: Array<MangaStatus> | null | undefined;
  isNull?: boolean | null | undefined;
  lessThan?: MangaStatus | null | undefined;
  lessThanOrEqualTo?: MangaStatus | null | undefined;
  notDistinctFrom?: MangaStatus | null | undefined;
  notEqualTo?: MangaStatus | null | undefined;
  notEqualToAll?: Array<MangaStatus> | null | undefined;
  notEqualToAny?: Array<MangaStatus> | null | undefined;
  notIn?: Array<MangaStatus> | null | undefined;
};

export type PartialBackupFlagsInput = {
  includeCategories?: boolean | null | undefined;
  includeChapters?: boolean | null | undefined;
  includeClientData?: boolean | null | undefined;
  includeHistory?: boolean | null | undefined;
  includeManga?: boolean | null | undefined;
  includeServerSettings?: boolean | null | undefined;
  includeTracking?: boolean | null | undefined;
};

export type PartialSettingsTypeInput = {
  authMode?: AuthMode | null | undefined;
  authPassword?: string | null | undefined;
  authUsername?: string | null | undefined;
  autoBackupIncludeCategories?: boolean | null | undefined;
  autoBackupIncludeChapters?: boolean | null | undefined;
  autoBackupIncludeClientData?: boolean | null | undefined;
  autoBackupIncludeHistory?: boolean | null | undefined;
  autoBackupIncludeManga?: boolean | null | undefined;
  autoBackupIncludeServerSettings?: boolean | null | undefined;
  autoBackupIncludeTracking?: boolean | null | undefined;
  autoDownloadIgnoreReUploads?: boolean | null | undefined;
  autoDownloadNewChapters?: boolean | null | undefined;
  autoDownloadNewChaptersLimit?: number | null | undefined;
  backupInterval?: number | null | undefined;
  backupPath?: string | null | undefined;
  backupTTL?: number | null | undefined;
  backupTime?: string | null | undefined;
  databasePassword?: string | null | undefined;
  databaseType?: DatabaseType | null | undefined;
  databaseUrl?: string | null | undefined;
  databaseUsername?: string | null | undefined;
  debugLogsEnabled?: boolean | null | undefined;
  downloadAsCbz?: boolean | null | undefined;
  downloadConversions?: Array<SettingsDownloadConversionTypeInput> | null | undefined;
  downloadsPath?: string | null | undefined;
  electronPath?: string | null | undefined;
  excludeCompleted?: boolean | null | undefined;
  excludeEntryWithUnreadChapters?: boolean | null | undefined;
  excludeNotStarted?: boolean | null | undefined;
  excludeUnreadChapters?: boolean | null | undefined;
  flareSolverrAsResponseFallback?: boolean | null | undefined;
  flareSolverrEnabled?: boolean | null | undefined;
  flareSolverrSessionName?: string | null | undefined;
  flareSolverrSessionTtl?: number | null | undefined;
  flareSolverrTimeout?: number | null | undefined;
  flareSolverrUrl?: string | null | undefined;
  globalUpdateInterval?: number | null | undefined;
  initialOpenInBrowserEnabled?: boolean | null | undefined;
  ip?: string | null | undefined;
  jwtAudience?: string | null | undefined;
  jwtRefreshExpiry?: unknown;
  jwtTokenExpiry?: unknown;
  kcefEnabled?: boolean | null | undefined;
  koreaderSyncChecksumMethod?: KoreaderSyncChecksumMethod | null | undefined;
  koreaderSyncPercentageTolerance?: number | null | undefined;
  koreaderSyncStrategyBackward?: KoreaderSyncConflictStrategy | null | undefined;
  koreaderSyncStrategyForward?: KoreaderSyncConflictStrategy | null | undefined;
  localSourcePath?: string | null | undefined;
  maxLogFileSize?: string | null | undefined;
  maxLogFiles?: number | null | undefined;
  maxLogFolderSize?: string | null | undefined;
  maxSourcesInParallel?: number | null | undefined;
  opdsCbzMimetype?: CbzMediaType | null | undefined;
  opdsChapterSortOrder?: SortOrder | null | undefined;
  opdsEnablePageReadProgress?: boolean | null | undefined;
  opdsItemsPerPage?: number | null | undefined;
  opdsMarkAsReadOnDownload?: boolean | null | undefined;
  opdsShowOnlyDownloadedChapters?: boolean | null | undefined;
  opdsShowOnlyUnreadChapters?: boolean | null | undefined;
  opdsSkipChapterMetadataFeed?: boolean | null | undefined;
  opdsUseBinaryFileSizes?: boolean | null | undefined;
  port?: number | null | undefined;
  serveConversions?: Array<SettingsDownloadConversionTypeInput> | null | undefined;
  socksProxyEnabled?: boolean | null | undefined;
  socksProxyHost?: string | null | undefined;
  socksProxyPassword?: string | null | undefined;
  socksProxyPort?: string | null | undefined;
  socksProxyUsername?: string | null | undefined;
  socksProxyVersion?: number | null | undefined;
  syncDataCategories?: boolean | null | undefined;
  syncDataChapters?: boolean | null | undefined;
  syncDataHistory?: boolean | null | undefined;
  syncDataManga?: boolean | null | undefined;
  syncDataTracking?: boolean | null | undefined;
  syncInterval?: unknown;
  syncYomiApiKey?: string | null | undefined;
  syncYomiEnabled?: boolean | null | undefined;
  syncYomiHost?: string | null | undefined;
  systemTrayEnabled?: boolean | null | undefined;
  updateMangas?: boolean | null | undefined;
  useHikariConnectionPool?: boolean | null | undefined;
  webUIChannel?: WebUiChannel | null | undefined;
  webUIFlavor?: WebUiFlavor | null | undefined;
  webUIInterface?: WebUiInterface | null | undefined;
  webUIUpdateCheckInterval?: number | null | undefined;
};

export type RemoveExtensionStoreInput = {
  clientMutationId?: string | null | undefined;
  indexUrl: string;
};

export type ReorderChapterDownloadInput = {
  chapterId: number;
  clientMutationId?: string | null | undefined;
  to: number;
};

export type RestoreBackupInput = {
  backup: unknown;
  clientMutationId?: string | null | undefined;
  flags?: PartialBackupFlagsInput | null | undefined;
};

export type SearchTrackerInput = {
  query: string;
  trackerId: number;
};

export type SetMangaMetaInput = {
  clientMutationId?: string | null | undefined;
  meta: MangaMetaTypeInput;
};

export type SetSettingsInput = {
  clientMutationId?: string | null | undefined;
  settings: PartialSettingsTypeInput;
};

export type SettingsDownloadConversionHeaderTypeInput = {
  name: string;
  value: string;
};

export type SettingsDownloadConversionTypeInput = {
  callTimeout?: unknown;
  compressionLevel?: number | null | undefined;
  connectTimeout?: unknown;
  headers?: Array<SettingsDownloadConversionHeaderTypeInput> | null | undefined;
  mimeType: string;
  target: string;
};

export type SortOrder =
  | 'ASC'
  | 'ASC_NULLS_FIRST'
  | 'ASC_NULLS_LAST'
  | 'DESC'
  | 'DESC_NULLS_FIRST'
  | 'DESC_NULLS_LAST';

export type SortSelectionInput = {
  ascending: boolean;
  index: number;
};

export type SourcePreferenceChangeInput = {
  checkBoxState?: boolean | null | undefined;
  editTextState?: string | null | undefined;
  listState?: string | null | undefined;
  multiSelectState?: Array<string> | null | undefined;
  position: number;
  switchState?: boolean | null | undefined;
};

export type StartDownloaderInput = {
  clientMutationId?: string | null | undefined;
};

export type StopDownloaderInput = {
  clientMutationId?: string | null | undefined;
};

export type StringFilterInput = {
  distinctFrom?: string | null | undefined;
  distinctFromAll?: Array<string> | null | undefined;
  distinctFromAny?: Array<string> | null | undefined;
  distinctFromInsensitive?: string | null | undefined;
  distinctFromInsensitiveAll?: Array<string> | null | undefined;
  distinctFromInsensitiveAny?: Array<string> | null | undefined;
  endsWith?: string | null | undefined;
  endsWithAll?: Array<string> | null | undefined;
  endsWithAny?: Array<string> | null | undefined;
  endsWithInsensitive?: string | null | undefined;
  endsWithInsensitiveAll?: Array<string> | null | undefined;
  endsWithInsensitiveAny?: Array<string> | null | undefined;
  equalTo?: string | null | undefined;
  greaterThan?: string | null | undefined;
  greaterThanInsensitive?: string | null | undefined;
  greaterThanOrEqualTo?: string | null | undefined;
  greaterThanOrEqualToInsensitive?: string | null | undefined;
  in?: Array<string> | null | undefined;
  inInsensitive?: Array<string> | null | undefined;
  includes?: string | null | undefined;
  includesAll?: Array<string> | null | undefined;
  includesAny?: Array<string> | null | undefined;
  includesInsensitive?: string | null | undefined;
  includesInsensitiveAll?: Array<string> | null | undefined;
  includesInsensitiveAny?: Array<string> | null | undefined;
  isNull?: boolean | null | undefined;
  lessThan?: string | null | undefined;
  lessThanInsensitive?: string | null | undefined;
  lessThanOrEqualTo?: string | null | undefined;
  lessThanOrEqualToInsensitive?: string | null | undefined;
  like?: string | null | undefined;
  likeAll?: Array<string> | null | undefined;
  likeAny?: Array<string> | null | undefined;
  likeInsensitive?: string | null | undefined;
  likeInsensitiveAll?: Array<string> | null | undefined;
  likeInsensitiveAny?: Array<string> | null | undefined;
  notDistinctFrom?: string | null | undefined;
  notDistinctFromInsensitive?: string | null | undefined;
  notEndsWith?: string | null | undefined;
  notEndsWithAll?: Array<string> | null | undefined;
  notEndsWithAny?: Array<string> | null | undefined;
  notEndsWithInsensitive?: string | null | undefined;
  notEndsWithInsensitiveAll?: Array<string> | null | undefined;
  notEndsWithInsensitiveAny?: Array<string> | null | undefined;
  notEqualTo?: string | null | undefined;
  notEqualToAll?: Array<string> | null | undefined;
  notEqualToAny?: Array<string> | null | undefined;
  notIn?: Array<string> | null | undefined;
  notInInsensitive?: Array<string> | null | undefined;
  notIncludes?: string | null | undefined;
  notIncludesAll?: Array<string> | null | undefined;
  notIncludesAny?: Array<string> | null | undefined;
  notIncludesInsensitive?: string | null | undefined;
  notIncludesInsensitiveAll?: Array<string> | null | undefined;
  notIncludesInsensitiveAny?: Array<string> | null | undefined;
  notLike?: string | null | undefined;
  notLikeAll?: Array<string> | null | undefined;
  notLikeAny?: Array<string> | null | undefined;
  notLikeInsensitive?: string | null | undefined;
  notLikeInsensitiveAll?: Array<string> | null | undefined;
  notLikeInsensitiveAny?: Array<string> | null | undefined;
  notStartsWith?: string | null | undefined;
  notStartsWithAll?: Array<string> | null | undefined;
  notStartsWithAny?: Array<string> | null | undefined;
  notStartsWithInsensitive?: string | null | undefined;
  notStartsWithInsensitiveAll?: Array<string> | null | undefined;
  notStartsWithInsensitiveAny?: Array<string> | null | undefined;
  startsWith?: string | null | undefined;
  startsWithAll?: Array<string> | null | undefined;
  startsWithAny?: Array<string> | null | undefined;
  startsWithInsensitive?: string | null | undefined;
  startsWithInsensitiveAll?: Array<string> | null | undefined;
  startsWithInsensitiveAny?: Array<string> | null | undefined;
};

export type TrackProgressInput = {
  clientMutationId?: string | null | undefined;
  mangaId: number;
};

export type TriState =
  | 'EXCLUDE'
  | 'IGNORE'
  | 'INCLUDE';

export type UnbindTrackInput = {
  clientMutationId?: string | null | undefined;
  deleteRemoteTrack?: boolean | null | undefined;
  recordId: number;
};

export type UpdateCategoryInput = {
  clientMutationId?: string | null | undefined;
  id: number;
  patch: UpdateCategoryPatchInput;
};

export type UpdateCategoryOrderInput = {
  clientMutationId?: string | null | undefined;
  id: number;
  position: number;
};

export type UpdateCategoryPatchInput = {
  default?: boolean | null | undefined;
  includeInDownload?: IncludeOrExclude | null | undefined;
  includeInUpdate?: IncludeOrExclude | null | undefined;
  name?: string | null | undefined;
};

export type UpdateChapterInput = {
  clientMutationId?: string | null | undefined;
  id: number;
  patch: UpdateChapterPatchInput;
};

export type UpdateChapterPatchInput = {
  isBookmarked?: boolean | null | undefined;
  isRead?: boolean | null | undefined;
  lastPageRead?: number | null | undefined;
};

export type UpdateExtensionInput = {
  clientMutationId?: string | null | undefined;
  id: string;
  patch: UpdateExtensionPatchInput;
};

export type UpdateExtensionPatchInput = {
  install?: boolean | null | undefined;
  uninstall?: boolean | null | undefined;
  update?: boolean | null | undefined;
};

export type UpdateLibraryInput = {
  categories?: Array<number> | null | undefined;
  clientMutationId?: string | null | undefined;
};

export type UpdateMangaCategoriesInput = {
  clientMutationId?: string | null | undefined;
  id: number;
  patch: UpdateMangaCategoriesPatchInput;
};

export type UpdateMangaCategoriesPatchInput = {
  addToCategories?: Array<number> | null | undefined;
  clearCategories?: boolean | null | undefined;
  removeFromCategories?: Array<number> | null | undefined;
};

export type UpdateMangaInput = {
  clientMutationId?: string | null | undefined;
  id: number;
  patch: UpdateMangaPatchInput;
};

export type UpdateMangaPatchInput = {
  inLibrary?: boolean | null | undefined;
};

export type UpdateSourcePreferenceInput = {
  change: SourcePreferenceChangeInput;
  clientMutationId?: string | null | undefined;
  source: unknown;
};

export type UpdateStopInput = {
  clientMutationId?: string | null | undefined;
};

export type UpdateTrackInput = {
  clientMutationId?: string | null | undefined;
  finishDate?: unknown;
  lastChapterRead?: number | null | undefined;
  private?: boolean | null | undefined;
  recordId: number;
  scoreString?: string | null | undefined;
  startDate?: unknown;
  status?: number | null | undefined;
};

export type WebUiChannel =
  | 'BUNDLED'
  | 'PREVIEW'
  | 'STABLE';

export type WebUiFlavor =
  | 'CUSTOM'
  | 'VUI'
  | 'WEBUI';

export type WebUiInterface =
  | 'BROWSER'
  | 'ELECTRON';

export type CreateBackupMutationVariables = Exact<{
  input?: CreateBackupInput | null | undefined;
}>;


export type CreateBackupMutation = { createBackup: { url: string } };

export type RestoreBackupMutationVariables = Exact<{
  input: RestoreBackupInput;
}>;


export type RestoreBackupMutation = { restoreBackup: { status: { state: BackupRestoreState } | null } };

export type FetchSourceMangaMutationVariables = Exact<{
  input: FetchSourceMangaInput;
}>;


export type FetchSourceMangaMutation = { fetchSourceManga: { hasNextPage: boolean, mangas: Array<{ id: number, title: string, thumbnailUrl: string | null, inLibrary: boolean, status: MangaStatus }> } | null };

export type ToggleMangaLibraryMutationVariables = Exact<{
  input: UpdateMangaInput;
}>;


export type ToggleMangaLibraryMutation = { updateManga: { manga: { id: number, inLibrary: boolean } } | null };

export type CreateCategoryMutationVariables = Exact<{
  input: CreateCategoryInput;
}>;


export type CreateCategoryMutation = { createCategory: { category: { id: number, name: string, order: number } } | null };

export type DeleteCategoryMutationVariables = Exact<{
  input: DeleteCategoryInput;
}>;


export type DeleteCategoryMutation = { deleteCategory: { clientMutationId: string | null } | null };

export type UpdateCategoryMutationVariables = Exact<{
  input: UpdateCategoryInput;
}>;


export type UpdateCategoryMutation = { updateCategory: { category: { id: number, name: string, order: number } } | null };

export type UpdateCategoryOrderMutationVariables = Exact<{
  input: UpdateCategoryOrderInput;
}>;


export type UpdateCategoryOrderMutation = { updateCategoryOrder: { categories: Array<{ id: number, name: string, order: number }> } | null };

export type UpdateMangaCategoriesMutationVariables = Exact<{
  input: UpdateMangaCategoriesInput;
}>;


export type UpdateMangaCategoriesMutation = { updateMangaCategories: { manga: { id: number } } | null };

export type DeleteDownloadedChapterMutationVariables = Exact<{
  input: DeleteDownloadedChapterInput;
}>;


export type DeleteDownloadedChapterMutation = { deleteDownloadedChapter: { chapters: { id: number, isDownloaded: boolean } } | null };

export type EnqueueChapterDownloadMutationVariables = Exact<{
  input: EnqueueChapterDownloadInput;
}>;


export type EnqueueChapterDownloadMutation = { enqueueChapterDownload: { downloadStatus: { state: DownloaderState, queue: Array<{ chapter: { id: number } }> } } | null };

export type AddExtensionStoreMutationVariables = Exact<{
  input: AddExtensionStoreInput;
}>;


export type AddExtensionStoreMutation = { addExtensionStore: { extensionStore: { name: string, indexUrl: string, isLegacy: boolean, signingKey: string, badgeLabel: string } } | null };

export type RemoveExtensionStoreMutationVariables = Exact<{
  input: RemoveExtensionStoreInput;
}>;


export type RemoveExtensionStoreMutation = { removeExtensionStore: { extensionStore: { indexUrl: string } | null } | null };

export type FetchExtensionCatalogMutationVariables = Exact<{
  input: FetchExtensionsInput;
}>;


export type FetchExtensionCatalogMutation = { fetchExtensions: { extensions: Array<{ pkgName: string }> } | null };

export type ToggleExtensionInstallMutationVariables = Exact<{
  input: UpdateExtensionInput;
}>;


export type ToggleExtensionInstallMutation = { updateExtension: { extension: { pkgName: string, isInstalled: boolean } | null } | null };

export type ClearTemporaryLibraryImagesMutationVariables = Exact<{
  input: ClearCachedImagesInput;
}>;


export type ClearTemporaryLibraryImagesMutation = { clearCachedImages: { clientMutationId: string | null, cachedPages: boolean | null, cachedThumbnails: boolean | null, downloadedThumbnails: boolean | null } };

export type UpdateLibraryMutationVariables = Exact<{
  input: UpdateLibraryInput;
}>;


export type UpdateLibraryMutation = { updateLibrary: { updateStatus: { jobsInfo: { isRunning: boolean, finishedJobs: number, totalJobs: number, skippedMangasCount: number } } } | null };

export type FetchMangaDetailsMutationVariables = Exact<{
  input: FetchMangaInput;
}>;


export type FetchMangaDetailsMutation = { fetchManga: { manga: { id: number, initialized: boolean } } | null };

export type SaveMangaNoteMutationVariables = Exact<{
  input: SetMangaMetaInput;
}>;


export type SaveMangaNoteMutation = { setMangaMeta: { meta: { mangaId: number, key: string, value: string } } | null };

export type FetchChapterPagesMutationVariables = Exact<{
  input: FetchChapterPagesInput;
}>;


export type FetchChapterPagesMutation = { fetchChapterPages: { pages: Array<string> } | null };

export type UpdateChapterProgressMutationVariables = Exact<{
  input: UpdateChapterInput;
}>;


export type UpdateChapterProgressMutation = { updateChapter: { chapter: { id: number, isRead: boolean, isBookmarked: boolean, lastPageRead: number, lastReadAt: unknown } } | null };

export type GetRestoreStatusQueryVariables = Exact<{
  id: string;
}>;


export type GetRestoreStatusQuery = { restoreStatus: { state: BackupRestoreState, mangaProgress: number, totalManga: number } | null };

export type GetSourcesQueryVariables = Exact<{
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetSourcesQuery = { sources: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: unknown, name: string, lang: string, iconUrl: string, supportsLatest: boolean, isNsfw: boolean, isConfigurable: boolean, extension: { pkgName: string, isInstalled: boolean } }> } };

export type GetCleanupChapterContextQueryVariables = Exact<{
  id: number;
}>;


export type GetCleanupChapterContextQuery = { chapter: { id: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, isRead: boolean, isBookmarked: boolean, isDownloaded: boolean, mangaId: number, manga: { title: string, categories: { nodes: Array<{ id: number }> } } } };

export type ConnectionTestQueryVariables = Exact<{ [key: string]: never; }>;


export type ConnectionTestQuery = { __typename: 'Query' };

export type GetServerDownloadPreferencesQueryVariables = Exact<{ [key: string]: never; }>;


export type GetServerDownloadPreferencesQuery = { settings: { downloadAsCbz: boolean, maxSourcesInParallel: number, autoDownloadNewChapters: boolean, autoDownloadNewChaptersLimit: number, excludeEntryWithUnreadChapters: boolean, autoDownloadIgnoreReUploads: boolean } };

export type SetServerDownloadPreferencesMutationVariables = Exact<{
  input: SetSettingsInput;
}>;


export type SetServerDownloadPreferencesMutation = { setSettings: { settings: { downloadAsCbz: boolean, maxSourcesInParallel: number, autoDownloadNewChapters: boolean, autoDownloadNewChaptersLimit: number, excludeEntryWithUnreadChapters: boolean, autoDownloadIgnoreReUploads: boolean } } };

export type GetDownloadStatusQueryVariables = Exact<{ [key: string]: never; }>;


export type GetDownloadStatusQuery = { downloadStatus: { state: DownloaderState, queue: Array<{ position: number, progress: number, state: DownloadState, tries: number, chapter: { id: number, name: string, chapterNumber: number }, manga: { id: number, title: string, thumbnailUrl: string | null } }> } };

export type StartDownloaderMutationVariables = Exact<{
  input: StartDownloaderInput;
}>;


export type StartDownloaderMutation = { startDownloader: { downloadStatus: { state: DownloaderState } } | null };

export type StopDownloaderMutationVariables = Exact<{
  input: StopDownloaderInput;
}>;


export type StopDownloaderMutation = { stopDownloader: { downloadStatus: { state: DownloaderState } } | null };

export type ClearDownloaderMutationVariables = Exact<{
  input: ClearDownloaderInput;
}>;


export type ClearDownloaderMutation = { clearDownloader: { downloadStatus: { state: DownloaderState } } | null };

export type DequeueChapterDownloadMutationVariables = Exact<{
  input: DequeueChapterDownloadInput;
}>;


export type DequeueChapterDownloadMutation = { dequeueChapterDownload: { downloadStatus: { state: DownloaderState } } | null };

export type MoveServerDownloadMutationVariables = Exact<{
  input: ReorderChapterDownloadInput;
}>;


export type MoveServerDownloadMutation = { reorderChapterDownload: { downloadStatus: { queue: Array<{ state: DownloadState, position: number, chapter: { id: number } }> } } | null };

export type GetExtensionStoresQueryVariables = Exact<{ [key: string]: never; }>;


export type GetExtensionStoresQuery = { extensionStores: { totalCount: number, nodes: Array<{ name: string, indexUrl: string, isLegacy: boolean, signingKey: string, badgeLabel: string, contactWebsite: string, contactDiscord: string | null, extensionListUrl: string | null }> } };

export type GetExtensionsQueryVariables = Exact<{
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetExtensionsQuery = { extensions: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ pkgName: string, name: string, lang: string, isNsfw: boolean, isInstalled: boolean, iconUrl: string, versionName: string, hasUpdate: boolean, isObsolete: boolean, contentWarning: ContentWarning, extensionStore: { name: string, indexUrl: string } | null }> } };

export type GetExtensionStateQueryVariables = Exact<{
  pkgName: string;
}>;


export type GetExtensionStateQuery = { extension: { pkgName: string, isInstalled: boolean, hasUpdate: boolean, versionName: string } };

export type GetCategoriesQueryVariables = Exact<{ [key: string]: never; }>;


export type GetCategoriesQuery = { categories: { nodes: Array<{ id: number, name: string, order: number }> } };

export type GetLibraryQueryVariables = Exact<{
  filter?: MangaFilterInput | null | undefined;
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetLibraryQuery = { mangas: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, title: string, thumbnailUrl: string | null, unreadCount: number, downloadCount: number, status: MangaStatus, inLibraryAt: unknown, sourceId: unknown, chapters: { totalCount: number }, latestReadChapter: { lastReadAt: unknown } | null, latestFetchedChapter: { fetchedAt: unknown } | null, latestUploadedChapter: { uploadDate: unknown } | null, lastReadChapter: { id: number } | null, categories: { nodes: Array<{ id: number }> } }> } };

export type GetBookmarkedLibraryChaptersQueryVariables = Exact<{
  after?: unknown;
}>;


export type GetBookmarkedLibraryChaptersQuery = { chapters: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, mangaId: number }> } };

export type GetLibraryInsightsQueryVariables = Exact<{
  after?: unknown;
}>;


export type GetLibraryInsightsQuery = { mangas: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, title: string, thumbnailUrl: string | null, status: MangaStatus, genre: Array<string>, unreadCount: number, downloadCount: number, chapters: { totalCount: number }, trackRecords: { totalCount: number }, categories: { nodes: Array<{ id: number, name: string }> } }> } };

export type GetReleaseSampleQueryVariables = Exact<{
  id: number;
}>;


export type GetReleaseSampleQuery = { chapters: { nodes: Array<{ chapterNumber: number, uploadDate: unknown }> } };

export type GetLibraryPolicyQueryVariables = Exact<{ [key: string]: never; }>;


export type GetLibraryPolicyQuery = { settings: { globalUpdateInterval: number, excludeUnreadChapters: boolean, excludeNotStarted: boolean, excludeCompleted: boolean, updateMangas: boolean }, categories: { nodes: Array<{ id: number, name: string, order: number, default: boolean, includeInUpdate: IncludeOrExclude, includeInDownload: IncludeOrExclude }> } };

export type SetLibraryPolicyMutationVariables = Exact<{
  input: SetSettingsInput;
}>;


export type SetLibraryPolicyMutation = { setSettings: { settings: { globalUpdateInterval: number, excludeUnreadChapters: boolean, excludeNotStarted: boolean, excludeCompleted: boolean, updateMangas: boolean } } };

export type SetCollectionPolicyMutationVariables = Exact<{
  input: UpdateCategoryInput;
}>;


export type SetCollectionPolicyMutation = { updateCategory: { category: { id: number, name: string, order: number, default: boolean, includeInUpdate: IncludeOrExclude, includeInDownload: IncludeOrExclude } } | null };

export type StopLibraryUpdateMutationVariables = Exact<{
  input: UpdateStopInput;
}>;


export type StopLibraryUpdateMutation = { updateStop: { clientMutationId: string | null } };

export type GetLibraryUpdateStatusQueryVariables = Exact<{ [key: string]: never; }>;


export type GetLibraryUpdateStatusQuery = { libraryUpdateStatus: { jobsInfo: { isRunning: boolean, finishedJobs: number, totalJobs: number, skippedMangasCount: number } } };

export type GetMangaDetailsQueryVariables = Exact<{
  id: number;
}>;


export type GetMangaDetailsQuery = { manga: { id: number, initialized: boolean, title: string, author: string | null, artist: string | null, description: string | null, thumbnailUrl: string | null, status: MangaStatus, genre: Array<string>, inLibrary: boolean, realUrl: string | null, categories: { nodes: Array<{ id: number }> }, source: { name: string } | null, chapters: { nodes: Array<{ id: number, name: string, chapterNumber: number, sourceOrder: number, isRead: boolean, isBookmarked: boolean, isDownloaded: boolean, lastPageRead: number, pageCount: number, uploadDate: unknown, scanlator: string | null }> } } };

export type GetMangaNotesQueryVariables = Exact<{
  id: number;
}>;


export type GetMangaNotesQuery = { manga: { id: number, meta: Array<{ key: string, value: string }> } };

export type GetMigrationMangaQueryVariables = Exact<{
  id: number;
}>;


export type GetMigrationMangaQuery = { manga: { id: number, title: string, sourceId: unknown, inLibrary: boolean, categories: { nodes: Array<{ id: number }> } } };

export type GetMigrationChaptersQueryVariables = Exact<{
  mangaId: number;
  after?: unknown;
}>;


export type GetMigrationChaptersQuery = { chapters: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, mangaId: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, isRead: boolean, isBookmarked: boolean, lastPageRead: number }> } };

export type RefreshMigrationTargetMutationVariables = Exact<{
  input: FetchMangaAndChaptersInput;
}>;


export type RefreshMigrationTargetMutation = { fetchMangaAndChapters: { manga: { id: number }, chapters: Array<{ id: number }> } | null };

export type GetChapterQueryVariables = Exact<{
  id: number;
}>;


export type GetChapterQuery = { chapter: { id: number, url: string, realUrl: string | null, name: string, chapterNumber: number, isRead: boolean, isBookmarked: boolean, scanlator: string | null, uploadDate: unknown, lastPageRead: number, lastReadAt: unknown, pageCount: number, sourceOrder: number, mangaId: number, manga: { title: string, sourceId: unknown } } };

export type GetReadingChaptersQueryVariables = Exact<{
  mangaId: number;
  after?: unknown;
}>;


export type GetReadingChaptersQuery = { chapters: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, mangaId: number, name: string, chapterNumber: number, sourceOrder: number, isRead: boolean, isBookmarked: boolean, isDownloaded: boolean, uploadDate: unknown, scanlator: string | null, lastPageRead: number, pageCount: number }> } };

export type RuntimeInfoQueryVariables = Exact<{ [key: string]: never; }>;


export type RuntimeInfoQuery = { aboutServer: { version: string, platformInfo: { os: { name: string }, jvm: { javaVersion: string } } } };

export type RuntimeVersionQueryVariables = Exact<{ [key: string]: never; }>;


export type RuntimeVersionQuery = { aboutServer: { version: string } };

export type GetServerSettingsQueryVariables = Exact<{ [key: string]: never; }>;


export type GetServerSettingsQuery = { settings: { localSourcePath: string, globalUpdateInterval: number } };

type CatalogFilterFields_CheckBoxFilter_Fragment = { __typename: 'CheckBoxFilter', name: string, checkBoxDefault: boolean };

type CatalogFilterFields_GroupFilter_Fragment = { __typename: 'GroupFilter', name: string };

type CatalogFilterFields_HeaderFilter_Fragment = { __typename: 'HeaderFilter', name: string };

type CatalogFilterFields_SelectFilter_Fragment = { __typename: 'SelectFilter', name: string, values: Array<string>, selectDefault: number };

type CatalogFilterFields_SeparatorFilter_Fragment = { __typename: 'SeparatorFilter', name: string };

type CatalogFilterFields_SortFilter_Fragment = { __typename: 'SortFilter', name: string, values: Array<string>, sortDefault: { index: number, ascending: boolean } | null };

type CatalogFilterFields_TextFilter_Fragment = { __typename: 'TextFilter', name: string, textDefault: string };

type CatalogFilterFields_TriStateFilter_Fragment = { __typename: 'TriStateFilter', name: string, triStateDefault: TriState };

export type CatalogFilterFieldsFragment =
  | CatalogFilterFields_CheckBoxFilter_Fragment
  | CatalogFilterFields_GroupFilter_Fragment
  | CatalogFilterFields_HeaderFilter_Fragment
  | CatalogFilterFields_SelectFilter_Fragment
  | CatalogFilterFields_SeparatorFilter_Fragment
  | CatalogFilterFields_SortFilter_Fragment
  | CatalogFilterFields_TextFilter_Fragment
  | CatalogFilterFields_TriStateFilter_Fragment
;

export type GetSourceFiltersQueryVariables = Exact<{
  id: unknown;
}>;


export type GetSourceFiltersQuery = { aboutServer: { version: string }, source: { id: unknown, name: string, filters: Array<
      | { __typename: 'CheckBoxFilter', name: string, checkBoxDefault: boolean }
      | { __typename: 'GroupFilter', name: string, filters: Array<
          | { __typename: 'CheckBoxFilter', name: string, checkBoxDefault: boolean }
          | { __typename: 'GroupFilter', name: string }
          | { __typename: 'HeaderFilter', name: string }
          | { __typename: 'SelectFilter', name: string, values: Array<string>, selectDefault: number }
          | { __typename: 'SeparatorFilter', name: string }
          | { __typename: 'SortFilter', name: string, values: Array<string>, sortDefault: { index: number, ascending: boolean } | null }
          | { __typename: 'TextFilter', name: string, textDefault: string }
          | { __typename: 'TriStateFilter', name: string, triStateDefault: TriState }
        > }
      | { __typename: 'HeaderFilter', name: string }
      | { __typename: 'SelectFilter', name: string, values: Array<string>, selectDefault: number }
      | { __typename: 'SeparatorFilter', name: string }
      | { __typename: 'SortFilter', name: string, values: Array<string>, sortDefault: { index: number, ascending: boolean } | null }
      | { __typename: 'TextFilter', name: string, textDefault: string }
      | { __typename: 'TriStateFilter', name: string, triStateDefault: TriState }
    > } };

export type GetSourcePreferencesQueryVariables = Exact<{
  sourceId: unknown;
}>;


export type GetSourcePreferencesQuery = { source: { id: unknown, name: string, isConfigurable: boolean, preferences: Array<
      | { __typename: 'CheckBoxPreference', key: string | null, title: string | null, summary: string | null, enabled: boolean, visible: boolean, defaultBool: boolean, valueBool: boolean | null }
      | { __typename: 'EditTextPreference', key: string | null, title: string | null, summary: string | null, enabled: boolean, visible: boolean, defaultString: string | null, valueString: string | null }
      | { __typename: 'ListPreference', key: string | null, title: string | null, summary: string | null, entries: Array<string>, entryValues: Array<string>, enabled: boolean, visible: boolean, defaultString: string | null, valueString: string | null }
      | { __typename: 'MultiSelectListPreference', key: string | null, title: string | null, summary: string | null, enabled: boolean, visible: boolean, entries: Array<string>, entryValues: Array<string>, defaultStrings: Array<string> | null, valueStrings: Array<string> | null }
      | { __typename: 'SwitchPreference', key: string | null, title: string | null, summary: string | null, enabled: boolean, visible: boolean, defaultBool: boolean, valueBool: boolean | null }
    > } };

export type UpdateSourcePreferenceMutationVariables = Exact<{
  input: UpdateSourcePreferenceInput;
}>;


export type UpdateSourcePreferenceMutation = { updateSourcePreference: { source: { id: unknown }, preferences: Array<
      | { __typename: 'CheckBoxPreference', key: string | null, valueBool: boolean | null }
      | { __typename: 'EditTextPreference', key: string | null, valueString: string | null }
      | { __typename: 'ListPreference', key: string | null, valueString: string | null }
      | { __typename: 'MultiSelectListPreference', key: string | null, valueStrings: Array<string> | null }
      | { __typename: 'SwitchPreference', key: string | null, valueBool: boolean | null }
    > } | null };

export type GetTrackersQueryVariables = Exact<{ [key: string]: never; }>;


export type GetTrackersQuery = { trackers: { nodes: Array<{ id: number, name: string, icon: string, isLoggedIn: boolean, isTokenExpired: boolean, authUrl: string | null, scores: Array<string>, statuses: Array<{ name: string, value: number }> }> } };

export type GetMangaTrackersQueryVariables = Exact<{
  mangaId: number;
}>;


export type GetMangaTrackersQuery = { trackers: { nodes: Array<{ id: number, name: string, icon: string, isLoggedIn: boolean, isTokenExpired: boolean, supportsPrivateTracking: boolean, authUrl: string | null, scores: Array<string>, statuses: Array<{ name: string, value: number }> }> }, manga: { id: number, title: string, trackRecords: { nodes: Array<{ id: number, trackerId: number, mangaId: number, remoteId: unknown, title: string, lastChapterRead: number, totalChapters: number, score: number, displayScore: string, status: number, remoteUrl: string, private: boolean }> } }, chapters: { nodes: Array<{ chapterNumber: number }> } };

export type TrackerRecordFieldsFragment = { id: number, trackerId: number, mangaId: number, remoteId: unknown, title: string, lastChapterRead: number, totalChapters: number, score: number, displayScore: string, status: number, remoteUrl: string, private: boolean };

export type SearchTrackerQueryVariables = Exact<{
  input: SearchTrackerInput;
}>;


export type SearchTrackerQuery = { searchTracker: { trackSearches: Array<{ id: number, trackerId: number, remoteId: unknown, title: string, coverUrl: string, summary: string, totalChapters: number, lastChapterRead: number, trackingUrl: string, private: boolean, publishingStatus: string, publishingType: string }> } };

export type BindTrackerWorkMutationVariables = Exact<{
  input: BindTrackInput;
}>;


export type BindTrackerWorkMutation = { bindTrack: { trackRecord: { id: number, trackerId: number, mangaId: number, remoteId: unknown, title: string, lastChapterRead: number, totalChapters: number, score: number, displayScore: string, status: number, remoteUrl: string, private: boolean } } };

export type RefreshTrackerRecordMutationVariables = Exact<{
  input: FetchTrackInput;
}>;


export type RefreshTrackerRecordMutation = { fetchTrack: { trackRecord: { id: number, trackerId: number, mangaId: number, remoteId: unknown, title: string, lastChapterRead: number, totalChapters: number, score: number, displayScore: string, status: number, remoteUrl: string, private: boolean } } };

export type TrackProgressMutationVariables = Exact<{
  input: TrackProgressInput;
}>;


export type TrackProgressMutation = { trackProgress: { trackRecords: Array<{ id: number, trackerId: number, mangaId: number, remoteId: unknown, title: string, lastChapterRead: number, totalChapters: number, score: number, displayScore: string, status: number, remoteUrl: string, private: boolean }> } | null };

export type UnbindTrackMutationVariables = Exact<{
  input: UnbindTrackInput;
}>;


export type UnbindTrackMutation = { unbindTrack: { trackRecord: { id: number, mangaId: number } | null } };

export type UpdateTrackMutationVariables = Exact<{
  input: UpdateTrackInput;
}>;


export type UpdateTrackMutation = { updateTrack: { trackRecord: { id: number, trackerId: number, mangaId: number, remoteId: unknown, title: string, lastChapterRead: number, totalChapters: number, score: number, displayScore: string, status: number, remoteUrl: string, private: boolean } | null } };

export type LogoutTrackerMutationVariables = Exact<{
  input: LogoutTrackerInput;
}>;


export type LogoutTrackerMutation = { logoutTracker: { tracker: { id: number, isLoggedIn: boolean } } };

export type GetUpdatesQueryVariables = Exact<{
  filter?: ChapterFilterInput | null | undefined;
  order?: Array<ChapterOrderInput> | ChapterOrderInput | null | undefined;
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetUpdatesQuery = { chapters: { pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, name: string, chapterNumber: number, isRead: boolean, lastPageRead: number, pageCount: number, isDownloaded: boolean, uploadDate: unknown, fetchedAt: unknown, scanlator: string | null, mangaId: number, manga: { id: number, inLibraryAt: unknown, title: string, thumbnailUrl: string | null } }> } };

export type GetHistoryQueryVariables = Exact<{
  filter?: ChapterFilterInput | null | undefined;
  order?: Array<ChapterOrderInput> | ChapterOrderInput | null | undefined;
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetHistoryQuery = { chapters: { pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, name: string, chapterNumber: number, isRead: boolean, lastPageRead: number, lastReadAt: unknown, pageCount: number, scanlator: string | null, mangaId: number, manga: { id: number, title: string, thumbnailUrl: string | null } }> } };

export type FindHistoryBookIdsQueryVariables = Exact<{
  title: string;
  first: number;
  after?: unknown;
}>;


export type FindHistoryBookIdsQuery = { mangas: { nodes: Array<{ id: number }>, pageInfo: { hasNextPage: boolean, endCursor: unknown } } };

export const CatalogFilterFieldsFragmentDoc = gql`
    fragment CatalogFilterFields on Filter {
  __typename
  ... on HeaderFilter {
    name
  }
  ... on SeparatorFilter {
    name
  }
  ... on CheckBoxFilter {
    name
    checkBoxDefault: default
  }
  ... on TextFilter {
    name
    textDefault: default
  }
  ... on SelectFilter {
    name
    values
    selectDefault: default
  }
  ... on TriStateFilter {
    name
    triStateDefault: default
  }
  ... on SortFilter {
    name
    values
    sortDefault: default {
      index
      ascending
    }
  }
  ... on GroupFilter {
    name
  }
}
    `;
export const TrackerRecordFieldsFragmentDoc = gql`
    fragment TrackerRecordFields on TrackRecordType {
  id
  trackerId
  mangaId
  remoteId
  title
  lastChapterRead
  totalChapters
  score
  displayScore
  status
  remoteUrl
  private
}
    `;
export const CreateBackupDocument = gql`
    mutation CreateBackup($input: CreateBackupInput) {
  createBackup(input: $input) {
    url
  }
}
    `;
export const RestoreBackupDocument = gql`
    mutation RestoreBackup($input: RestoreBackupInput!) {
  restoreBackup(input: $input) {
    status {
      state
    }
  }
}
    `;
export const FetchSourceMangaDocument = gql`
    mutation FetchSourceManga($input: FetchSourceMangaInput!) {
  fetchSourceManga(input: $input) {
    hasNextPage
    mangas {
      id
      title
      thumbnailUrl
      inLibrary
      status
    }
  }
}
    `;
export const ToggleMangaLibraryDocument = gql`
    mutation ToggleMangaLibrary($input: UpdateMangaInput!) {
  updateManga(input: $input) {
    manga {
      id
      inLibrary
    }
  }
}
    `;
export const CreateCategoryDocument = gql`
    mutation CreateCategory($input: CreateCategoryInput!) {
  createCategory(input: $input) {
    category {
      id
      name
      order
    }
  }
}
    `;
export const DeleteCategoryDocument = gql`
    mutation DeleteCategory($input: DeleteCategoryInput!) {
  deleteCategory(input: $input) {
    clientMutationId
  }
}
    `;
export const UpdateCategoryDocument = gql`
    mutation UpdateCategory($input: UpdateCategoryInput!) {
  updateCategory(input: $input) {
    category {
      id
      name
      order
    }
  }
}
    `;
export const UpdateCategoryOrderDocument = gql`
    mutation UpdateCategoryOrder($input: UpdateCategoryOrderInput!) {
  updateCategoryOrder(input: $input) {
    categories {
      id
      name
      order
    }
  }
}
    `;
export const UpdateMangaCategoriesDocument = gql`
    mutation UpdateMangaCategories($input: UpdateMangaCategoriesInput!) {
  updateMangaCategories(input: $input) {
    manga {
      id
    }
  }
}
    `;
export const DeleteDownloadedChapterDocument = gql`
    mutation DeleteDownloadedChapter($input: DeleteDownloadedChapterInput!) {
  deleteDownloadedChapter(input: $input) {
    chapters {
      id
      isDownloaded
    }
  }
}
    `;
export const EnqueueChapterDownloadDocument = gql`
    mutation EnqueueChapterDownload($input: EnqueueChapterDownloadInput!) {
  enqueueChapterDownload(input: $input) {
    downloadStatus {
      state
      queue {
        chapter {
          id
        }
      }
    }
  }
}
    `;
export const AddExtensionStoreDocument = gql`
    mutation AddExtensionStore($input: AddExtensionStoreInput!) {
  addExtensionStore(input: $input) {
    extensionStore {
      name
      indexUrl
      isLegacy
      signingKey
      badgeLabel
    }
  }
}
    `;
export const RemoveExtensionStoreDocument = gql`
    mutation RemoveExtensionStore($input: RemoveExtensionStoreInput!) {
  removeExtensionStore(input: $input) {
    extensionStore {
      indexUrl
    }
  }
}
    `;
export const FetchExtensionCatalogDocument = gql`
    mutation FetchExtensionCatalog($input: FetchExtensionsInput!) {
  fetchExtensions(input: $input) {
    extensions {
      pkgName
    }
  }
}
    `;
export const ToggleExtensionInstallDocument = gql`
    mutation ToggleExtensionInstall($input: UpdateExtensionInput!) {
  updateExtension(input: $input) {
    extension {
      pkgName
      isInstalled
    }
  }
}
    `;
export const ClearTemporaryLibraryImagesDocument = gql`
    mutation ClearTemporaryLibraryImages($input: ClearCachedImagesInput!) {
  clearCachedImages(input: $input) {
    clientMutationId
    cachedPages
    cachedThumbnails
    downloadedThumbnails
  }
}
    `;
export const UpdateLibraryDocument = gql`
    mutation UpdateLibrary($input: UpdateLibraryInput!) {
  updateLibrary(input: $input) {
    updateStatus {
      jobsInfo {
        isRunning
        finishedJobs
        totalJobs
        skippedMangasCount
      }
    }
  }
}
    `;
export const FetchMangaDetailsDocument = gql`
    mutation FetchMangaDetails($input: FetchMangaInput!) {
  fetchManga(input: $input) {
    manga {
      id
      initialized
    }
  }
}
    `;
export const SaveMangaNoteDocument = gql`
    mutation SaveMangaNote($input: SetMangaMetaInput!) {
  setMangaMeta(input: $input) {
    meta {
      mangaId
      key
      value
    }
  }
}
    `;
export const FetchChapterPagesDocument = gql`
    mutation FetchChapterPages($input: FetchChapterPagesInput!) {
  fetchChapterPages(input: $input) {
    pages
  }
}
    `;
export const UpdateChapterProgressDocument = gql`
    mutation UpdateChapterProgress($input: UpdateChapterInput!) {
  updateChapter(input: $input) {
    chapter {
      id
      isRead
      isBookmarked
      lastPageRead
      lastReadAt
    }
  }
}
    `;
export const GetRestoreStatusDocument = gql`
    query GetRestoreStatus($id: String!) {
  restoreStatus(id: $id) {
    state
    mangaProgress
    totalManga
  }
}
    `;
export const GetSourcesDocument = gql`
    query GetSources($first: Int = 2000, $after: Cursor) {
  sources(first: $first, after: $after) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      name
      lang
      iconUrl
      supportsLatest
      isNsfw
      isConfigurable
      extension {
        pkgName
        isInstalled
      }
    }
  }
}
    `;
export const GetCleanupChapterContextDocument = gql`
    query GetCleanupChapterContext($id: Int!) {
  chapter(id: $id) {
    id
    name
    chapterNumber
    sourceOrder
    pageCount
    isRead
    isBookmarked
    isDownloaded
    mangaId
    manga {
      title
      categories {
        nodes {
          id
        }
      }
    }
  }
}
    `;
export const ConnectionTestDocument = gql`
    query ConnectionTest {
  __typename
}
    `;
export const GetServerDownloadPreferencesDocument = gql`
    query GetServerDownloadPreferences {
  settings {
    downloadAsCbz
    maxSourcesInParallel
    autoDownloadNewChapters
    autoDownloadNewChaptersLimit
    excludeEntryWithUnreadChapters
    autoDownloadIgnoreReUploads
  }
}
    `;
export const SetServerDownloadPreferencesDocument = gql`
    mutation SetServerDownloadPreferences($input: SetSettingsInput!) {
  setSettings(input: $input) {
    settings {
      downloadAsCbz
      maxSourcesInParallel
      autoDownloadNewChapters
      autoDownloadNewChaptersLimit
      excludeEntryWithUnreadChapters
      autoDownloadIgnoreReUploads
    }
  }
}
    `;
export const GetDownloadStatusDocument = gql`
    query GetDownloadStatus {
  downloadStatus {
    state
    queue {
      position
      progress
      state
      tries
      chapter {
        id
        name
        chapterNumber
      }
      manga {
        id
        title
        thumbnailUrl
      }
    }
  }
}
    `;
export const StartDownloaderDocument = gql`
    mutation StartDownloader($input: StartDownloaderInput!) {
  startDownloader(input: $input) {
    downloadStatus {
      state
    }
  }
}
    `;
export const StopDownloaderDocument = gql`
    mutation StopDownloader($input: StopDownloaderInput!) {
  stopDownloader(input: $input) {
    downloadStatus {
      state
    }
  }
}
    `;
export const ClearDownloaderDocument = gql`
    mutation ClearDownloader($input: ClearDownloaderInput!) {
  clearDownloader(input: $input) {
    downloadStatus {
      state
    }
  }
}
    `;
export const DequeueChapterDownloadDocument = gql`
    mutation DequeueChapterDownload($input: DequeueChapterDownloadInput!) {
  dequeueChapterDownload(input: $input) {
    downloadStatus {
      state
    }
  }
}
    `;
export const MoveServerDownloadDocument = gql`
    mutation MoveServerDownload($input: ReorderChapterDownloadInput!) {
  reorderChapterDownload(input: $input) {
    downloadStatus {
      queue {
        state
        position
        chapter {
          id
        }
      }
    }
  }
}
    `;
export const GetExtensionStoresDocument = gql`
    query GetExtensionStores {
  extensionStores(first: 100) {
    totalCount
    nodes {
      name
      indexUrl
      isLegacy
      signingKey
      badgeLabel
      contactWebsite
      contactDiscord
      extensionListUrl
    }
  }
}
    `;
export const GetExtensionsDocument = gql`
    query GetExtensions($first: Int = 2000, $after: Cursor) {
  extensions(first: $first, after: $after) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      pkgName
      name
      lang
      isNsfw
      isInstalled
      iconUrl
      versionName
      hasUpdate
      isObsolete
      contentWarning
      extensionStore {
        name
        indexUrl
      }
    }
  }
}
    `;
export const GetExtensionStateDocument = gql`
    query GetExtensionState($pkgName: String!) {
  extension(pkgName: $pkgName) {
    pkgName
    isInstalled
    hasUpdate
    versionName
  }
}
    `;
export const GetCategoriesDocument = gql`
    query GetCategories {
  categories {
    nodes {
      id
      name
      order
    }
  }
}
    `;
export const GetLibraryDocument = gql`
    query GetLibrary($filter: MangaFilterInput, $first: Int, $after: Cursor) {
  mangas(filter: $filter, first: $first, after: $after) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      title
      thumbnailUrl
      unreadCount
      downloadCount
      status
      inLibraryAt
      sourceId
      chapters {
        totalCount
      }
      latestReadChapter {
        lastReadAt
      }
      latestFetchedChapter {
        fetchedAt
      }
      latestUploadedChapter {
        uploadDate
      }
      lastReadChapter {
        id
      }
      categories {
        nodes {
          id
        }
      }
    }
  }
}
    `;
export const GetBookmarkedLibraryChaptersDocument = gql`
    query GetBookmarkedLibraryChapters($after: Cursor) {
  chapters(
    filter: {inLibrary: {equalTo: true}, isBookmarked: {equalTo: true}}
    first: 200
    after: $after
    order: [{by: ID, byType: ASC}]
  ) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      mangaId
    }
  }
}
    `;
export const GetLibraryInsightsDocument = gql`
    query GetLibraryInsights($after: Cursor) {
  mangas(filter: {inLibrary: {equalTo: true}}, first: 100, after: $after) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      title
      thumbnailUrl
      status
      genre
      unreadCount
      downloadCount
      chapters {
        totalCount
      }
      trackRecords {
        totalCount
      }
      categories {
        nodes {
          id
          name
        }
      }
    }
  }
}
    `;
export const GetReleaseSampleDocument = gql`
    query GetReleaseSample($id: Int!) {
  chapters(
    filter: {mangaId: {equalTo: $id}}
    first: 30
    order: [{by: UPLOAD_DATE, byType: DESC}, {by: ID, byType: DESC}]
  ) {
    nodes {
      chapterNumber
      uploadDate
    }
  }
}
    `;
export const GetLibraryPolicyDocument = gql`
    query GetLibraryPolicy {
  settings {
    globalUpdateInterval
    excludeUnreadChapters
    excludeNotStarted
    excludeCompleted
    updateMangas
  }
  categories {
    nodes {
      id
      name
      order
      default
      includeInUpdate
      includeInDownload
    }
  }
}
    `;
export const SetLibraryPolicyDocument = gql`
    mutation SetLibraryPolicy($input: SetSettingsInput!) {
  setSettings(input: $input) {
    settings {
      globalUpdateInterval
      excludeUnreadChapters
      excludeNotStarted
      excludeCompleted
      updateMangas
    }
  }
}
    `;
export const SetCollectionPolicyDocument = gql`
    mutation SetCollectionPolicy($input: UpdateCategoryInput!) {
  updateCategory(input: $input) {
    category {
      id
      name
      order
      default
      includeInUpdate
      includeInDownload
    }
  }
}
    `;
export const StopLibraryUpdateDocument = gql`
    mutation StopLibraryUpdate($input: UpdateStopInput!) {
  updateStop(input: $input) {
    clientMutationId
  }
}
    `;
export const GetLibraryUpdateStatusDocument = gql`
    query GetLibraryUpdateStatus {
  libraryUpdateStatus {
    jobsInfo {
      isRunning
      finishedJobs
      totalJobs
      skippedMangasCount
    }
  }
}
    `;
export const GetMangaDetailsDocument = gql`
    query GetMangaDetails($id: Int!) {
  manga(id: $id) {
    id
    initialized
    title
    author
    artist
    description
    thumbnailUrl
    status
    genre
    inLibrary
    realUrl
    categories {
      nodes {
        id
      }
    }
    source {
      name
    }
    chapters {
      nodes {
        id
        name
        chapterNumber
        sourceOrder
        isRead
        isBookmarked
        isDownloaded
        lastPageRead
        pageCount
        uploadDate
        scanlator
      }
    }
  }
}
    `;
export const GetMangaNotesDocument = gql`
    query GetMangaNotes($id: Int!) {
  manga(id: $id) {
    id
    meta {
      key
      value
    }
  }
}
    `;
export const GetMigrationMangaDocument = gql`
    query GetMigrationManga($id: Int!) {
  manga(id: $id) {
    id
    title
    sourceId
    inLibrary
    categories {
      nodes {
        id
      }
    }
  }
}
    `;
export const GetMigrationChaptersDocument = gql`
    query GetMigrationChapters($mangaId: Int!, $after: Cursor) {
  chapters(
    condition: {mangaId: $mangaId}
    first: 200
    after: $after
    order: [{by: ID, byType: ASC}]
  ) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      mangaId
      name
      chapterNumber
      sourceOrder
      pageCount
      isRead
      isBookmarked
      lastPageRead
    }
  }
}
    `;
export const RefreshMigrationTargetDocument = gql`
    mutation RefreshMigrationTarget($input: FetchMangaAndChaptersInput!) {
  fetchMangaAndChapters(input: $input) {
    manga {
      id
    }
    chapters {
      id
    }
  }
}
    `;
export const GetChapterDocument = gql`
    query GetChapter($id: Int!) {
  chapter(id: $id) {
    id
    url
    realUrl
    name
    chapterNumber
    isRead
    isBookmarked
    scanlator
    uploadDate
    lastPageRead
    lastReadAt
    pageCount
    sourceOrder
    mangaId
    manga {
      title
      sourceId
    }
  }
}
    `;
export const GetReadingChaptersDocument = gql`
    query GetReadingChapters($mangaId: Int!, $after: Cursor) {
  chapters(
    condition: {mangaId: $mangaId}
    first: 200
    after: $after
    order: [{by: ID, byType: ASC}]
  ) {
    totalCount
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      mangaId
      name
      chapterNumber
      sourceOrder
      isRead
      isBookmarked
      isDownloaded
      uploadDate
      scanlator
      lastPageRead
      pageCount
    }
  }
}
    `;
export const RuntimeInfoDocument = gql`
    query RuntimeInfo {
  aboutServer {
    version
    platformInfo {
      os {
        name
      }
      jvm {
        javaVersion
      }
    }
  }
}
    `;
export const RuntimeVersionDocument = gql`
    query RuntimeVersion {
  aboutServer {
    version
  }
}
    `;
export const GetServerSettingsDocument = gql`
    query GetServerSettings {
  settings {
    localSourcePath
    globalUpdateInterval
  }
}
    `;
export const GetSourceFiltersDocument = gql`
    query GetSourceFilters($id: LongString!) {
  aboutServer {
    version
  }
  source(id: $id) {
    id
    name
    filters {
      ...CatalogFilterFields
      ... on GroupFilter {
        filters {
          ...CatalogFilterFields
        }
      }
    }
  }
}
    ${CatalogFilterFieldsFragmentDoc}`;
export const GetSourcePreferencesDocument = gql`
    query GetSourcePreferences($sourceId: LongString!) {
  source(id: $sourceId) {
    id
    name
    isConfigurable
    preferences {
      __typename
      ... on CheckBoxPreference {
        key
        title
        summary
        defaultBool: default
        valueBool: currentValue
        enabled
        visible
      }
      ... on EditTextPreference {
        key
        title
        summary
        defaultString: default
        valueString: currentValue
        enabled
        visible
      }
      ... on ListPreference {
        key
        title
        summary
        defaultString: default
        valueString: currentValue
        entries
        entryValues
        enabled
        visible
      }
      ... on SwitchPreference {
        key
        title
        summary
        defaultBool: default
        valueBool: currentValue
        enabled
        visible
      }
      ... on MultiSelectListPreference {
        key
        title
        summary
        enabled
        visible
        entries
        entryValues
        defaultStrings: default
        valueStrings: currentValue
      }
    }
  }
}
    `;
export const UpdateSourcePreferenceDocument = gql`
    mutation UpdateSourcePreference($input: UpdateSourcePreferenceInput!) {
  updateSourcePreference(input: $input) {
    source {
      id
    }
    preferences {
      __typename
      ... on CheckBoxPreference {
        key
        valueBool: currentValue
      }
      ... on EditTextPreference {
        key
        valueString: currentValue
      }
      ... on ListPreference {
        key
        valueString: currentValue
      }
      ... on SwitchPreference {
        key
        valueBool: currentValue
      }
      ... on MultiSelectListPreference {
        key
        valueStrings: currentValue
      }
    }
  }
}
    `;
export const GetTrackersDocument = gql`
    query GetTrackers {
  trackers {
    nodes {
      id
      name
      icon
      isLoggedIn
      isTokenExpired
      authUrl
      scores
      statuses {
        name
        value
      }
    }
  }
}
    `;
export const GetMangaTrackersDocument = gql`
    query GetMangaTrackers($mangaId: Int!) {
  trackers {
    nodes {
      id
      name
      icon
      isLoggedIn
      isTokenExpired
      supportsPrivateTracking
      authUrl
      scores
      statuses {
        name
        value
      }
    }
  }
  manga(id: $mangaId) {
    id
    title
    trackRecords {
      nodes {
        ...TrackerRecordFields
      }
    }
  }
  chapters(
    condition: {mangaId: $mangaId, isRead: true}
    first: 1
    order: [{by: CHAPTER_NUMBER, byType: DESC}]
  ) {
    nodes {
      chapterNumber
    }
  }
}
    ${TrackerRecordFieldsFragmentDoc}`;
export const SearchTrackerDocument = gql`
    query SearchTracker($input: SearchTrackerInput!) {
  searchTracker(input: $input) {
    trackSearches {
      id
      trackerId
      remoteId
      title
      coverUrl
      summary
      totalChapters
      lastChapterRead
      trackingUrl
      private
      publishingStatus
      publishingType
    }
  }
}
    `;
export const BindTrackerWorkDocument = gql`
    mutation BindTrackerWork($input: BindTrackInput!) {
  bindTrack(input: $input) {
    trackRecord {
      ...TrackerRecordFields
    }
  }
}
    ${TrackerRecordFieldsFragmentDoc}`;
export const RefreshTrackerRecordDocument = gql`
    mutation RefreshTrackerRecord($input: FetchTrackInput!) {
  fetchTrack(input: $input) {
    trackRecord {
      ...TrackerRecordFields
    }
  }
}
    ${TrackerRecordFieldsFragmentDoc}`;
export const TrackProgressDocument = gql`
    mutation TrackProgress($input: TrackProgressInput!) {
  trackProgress(input: $input) {
    trackRecords {
      ...TrackerRecordFields
    }
  }
}
    ${TrackerRecordFieldsFragmentDoc}`;
export const UnbindTrackDocument = gql`
    mutation UnbindTrack($input: UnbindTrackInput!) {
  unbindTrack(input: $input) {
    trackRecord {
      id
      mangaId
    }
  }
}
    `;
export const UpdateTrackDocument = gql`
    mutation UpdateTrack($input: UpdateTrackInput!) {
  updateTrack(input: $input) {
    trackRecord {
      ...TrackerRecordFields
    }
  }
}
    ${TrackerRecordFieldsFragmentDoc}`;
export const LogoutTrackerDocument = gql`
    mutation LogoutTracker($input: LogoutTrackerInput!) {
  logoutTracker(input: $input) {
    tracker {
      id
      isLoggedIn
    }
  }
}
    `;
export const GetUpdatesDocument = gql`
    query GetUpdates($filter: ChapterFilterInput, $order: [ChapterOrderInput!], $first: Int, $after: Cursor) {
  chapters(filter: $filter, order: $order, first: $first, after: $after) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      name
      chapterNumber
      isRead
      lastPageRead
      pageCount
      isDownloaded
      uploadDate
      fetchedAt
      scanlator
      mangaId
      manga {
        id
        inLibraryAt
        title
        thumbnailUrl
      }
    }
  }
}
    `;
export const GetHistoryDocument = gql`
    query GetHistory($filter: ChapterFilterInput, $order: [ChapterOrderInput!], $first: Int, $after: Cursor) {
  chapters(filter: $filter, order: $order, first: $first, after: $after) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      name
      chapterNumber
      isRead
      lastPageRead
      lastReadAt
      pageCount
      scanlator
      mangaId
      manga {
        id
        title
        thumbnailUrl
      }
    }
  }
}
    `;
export const FindHistoryBookIdsDocument = gql`
    query FindHistoryBookIds($title: String!, $first: Int!, $after: Cursor) {
  mangas(
    filter: {title: {includesInsensitive: $title}}
    order: [{by: ID, byType: ASC}]
    first: $first
    after: $after
  ) {
    nodes {
      id
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
    `;

export type SdkFunctionWrapper = <T>(action: (requestHeaders?:Record<string, string>) => Promise<T>, operationName: string, operationType?: string, variables?: any) => Promise<T>;


const defaultWrapper: SdkFunctionWrapper = (action, _operationName, _operationType, _variables) => action();

export function getSdk(client: GraphQLClient, withWrapper: SdkFunctionWrapper = defaultWrapper) {
  return {
    CreateBackup(variables?: CreateBackupMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<CreateBackupMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<CreateBackupMutation>({ document: CreateBackupDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'CreateBackup', 'mutation', variables);
    },
    RestoreBackup(variables: RestoreBackupMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RestoreBackupMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<RestoreBackupMutation>({ document: RestoreBackupDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RestoreBackup', 'mutation', variables);
    },
    FetchSourceManga(variables: FetchSourceMangaMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<FetchSourceMangaMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<FetchSourceMangaMutation>({ document: FetchSourceMangaDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'FetchSourceManga', 'mutation', variables);
    },
    ToggleMangaLibrary(variables: ToggleMangaLibraryMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ToggleMangaLibraryMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<ToggleMangaLibraryMutation>({ document: ToggleMangaLibraryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ToggleMangaLibrary', 'mutation', variables);
    },
    CreateCategory(variables: CreateCategoryMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<CreateCategoryMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<CreateCategoryMutation>({ document: CreateCategoryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'CreateCategory', 'mutation', variables);
    },
    DeleteCategory(variables: DeleteCategoryMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<DeleteCategoryMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<DeleteCategoryMutation>({ document: DeleteCategoryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'DeleteCategory', 'mutation', variables);
    },
    UpdateCategory(variables: UpdateCategoryMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateCategoryMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateCategoryMutation>({ document: UpdateCategoryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateCategory', 'mutation', variables);
    },
    UpdateCategoryOrder(variables: UpdateCategoryOrderMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateCategoryOrderMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateCategoryOrderMutation>({ document: UpdateCategoryOrderDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateCategoryOrder', 'mutation', variables);
    },
    UpdateMangaCategories(variables: UpdateMangaCategoriesMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateMangaCategoriesMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateMangaCategoriesMutation>({ document: UpdateMangaCategoriesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateMangaCategories', 'mutation', variables);
    },
    DeleteDownloadedChapter(variables: DeleteDownloadedChapterMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<DeleteDownloadedChapterMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<DeleteDownloadedChapterMutation>({ document: DeleteDownloadedChapterDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'DeleteDownloadedChapter', 'mutation', variables);
    },
    EnqueueChapterDownload(variables: EnqueueChapterDownloadMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<EnqueueChapterDownloadMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<EnqueueChapterDownloadMutation>({ document: EnqueueChapterDownloadDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'EnqueueChapterDownload', 'mutation', variables);
    },
    AddExtensionStore(variables: AddExtensionStoreMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<AddExtensionStoreMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<AddExtensionStoreMutation>({ document: AddExtensionStoreDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'AddExtensionStore', 'mutation', variables);
    },
    RemoveExtensionStore(variables: RemoveExtensionStoreMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RemoveExtensionStoreMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<RemoveExtensionStoreMutation>({ document: RemoveExtensionStoreDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RemoveExtensionStore', 'mutation', variables);
    },
    FetchExtensionCatalog(variables: FetchExtensionCatalogMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<FetchExtensionCatalogMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<FetchExtensionCatalogMutation>({ document: FetchExtensionCatalogDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'FetchExtensionCatalog', 'mutation', variables);
    },
    ToggleExtensionInstall(variables: ToggleExtensionInstallMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ToggleExtensionInstallMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<ToggleExtensionInstallMutation>({ document: ToggleExtensionInstallDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ToggleExtensionInstall', 'mutation', variables);
    },
    ClearTemporaryLibraryImages(variables: ClearTemporaryLibraryImagesMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ClearTemporaryLibraryImagesMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<ClearTemporaryLibraryImagesMutation>({ document: ClearTemporaryLibraryImagesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ClearTemporaryLibraryImages', 'mutation', variables);
    },
    UpdateLibrary(variables: UpdateLibraryMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateLibraryMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateLibraryMutation>({ document: UpdateLibraryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateLibrary', 'mutation', variables);
    },
    FetchMangaDetails(variables: FetchMangaDetailsMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<FetchMangaDetailsMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<FetchMangaDetailsMutation>({ document: FetchMangaDetailsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'FetchMangaDetails', 'mutation', variables);
    },
    SaveMangaNote(variables: SaveMangaNoteMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SaveMangaNoteMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SaveMangaNoteMutation>({ document: SaveMangaNoteDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SaveMangaNote', 'mutation', variables);
    },
    FetchChapterPages(variables: FetchChapterPagesMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<FetchChapterPagesMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<FetchChapterPagesMutation>({ document: FetchChapterPagesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'FetchChapterPages', 'mutation', variables);
    },
    UpdateChapterProgress(variables: UpdateChapterProgressMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateChapterProgressMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateChapterProgressMutation>({ document: UpdateChapterProgressDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateChapterProgress', 'mutation', variables);
    },
    GetRestoreStatus(variables: GetRestoreStatusQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetRestoreStatusQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetRestoreStatusQuery>({ document: GetRestoreStatusDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetRestoreStatus', 'query', variables);
    },
    GetSources(variables?: GetSourcesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetSourcesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetSourcesQuery>({ document: GetSourcesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetSources', 'query', variables);
    },
    GetCleanupChapterContext(variables: GetCleanupChapterContextQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetCleanupChapterContextQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetCleanupChapterContextQuery>({ document: GetCleanupChapterContextDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetCleanupChapterContext', 'query', variables);
    },
    ConnectionTest(variables?: ConnectionTestQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ConnectionTestQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<ConnectionTestQuery>({ document: ConnectionTestDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ConnectionTest', 'query', variables);
    },
    GetServerDownloadPreferences(variables?: GetServerDownloadPreferencesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetServerDownloadPreferencesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetServerDownloadPreferencesQuery>({ document: GetServerDownloadPreferencesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetServerDownloadPreferences', 'query', variables);
    },
    SetServerDownloadPreferences(variables: SetServerDownloadPreferencesMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SetServerDownloadPreferencesMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SetServerDownloadPreferencesMutation>({ document: SetServerDownloadPreferencesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SetServerDownloadPreferences', 'mutation', variables);
    },
    GetDownloadStatus(variables?: GetDownloadStatusQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetDownloadStatusQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetDownloadStatusQuery>({ document: GetDownloadStatusDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetDownloadStatus', 'query', variables);
    },
    StartDownloader(variables: StartDownloaderMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<StartDownloaderMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<StartDownloaderMutation>({ document: StartDownloaderDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'StartDownloader', 'mutation', variables);
    },
    StopDownloader(variables: StopDownloaderMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<StopDownloaderMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<StopDownloaderMutation>({ document: StopDownloaderDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'StopDownloader', 'mutation', variables);
    },
    ClearDownloader(variables: ClearDownloaderMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ClearDownloaderMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<ClearDownloaderMutation>({ document: ClearDownloaderDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ClearDownloader', 'mutation', variables);
    },
    DequeueChapterDownload(variables: DequeueChapterDownloadMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<DequeueChapterDownloadMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<DequeueChapterDownloadMutation>({ document: DequeueChapterDownloadDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'DequeueChapterDownload', 'mutation', variables);
    },
    MoveServerDownload(variables: MoveServerDownloadMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<MoveServerDownloadMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<MoveServerDownloadMutation>({ document: MoveServerDownloadDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'MoveServerDownload', 'mutation', variables);
    },
    GetExtensionStores(variables?: GetExtensionStoresQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetExtensionStoresQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetExtensionStoresQuery>({ document: GetExtensionStoresDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetExtensionStores', 'query', variables);
    },
    GetExtensions(variables?: GetExtensionsQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetExtensionsQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetExtensionsQuery>({ document: GetExtensionsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetExtensions', 'query', variables);
    },
    GetExtensionState(variables: GetExtensionStateQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetExtensionStateQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetExtensionStateQuery>({ document: GetExtensionStateDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetExtensionState', 'query', variables);
    },
    GetCategories(variables?: GetCategoriesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetCategoriesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetCategoriesQuery>({ document: GetCategoriesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetCategories', 'query', variables);
    },
    GetLibrary(variables?: GetLibraryQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetLibraryQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetLibraryQuery>({ document: GetLibraryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetLibrary', 'query', variables);
    },
    GetBookmarkedLibraryChapters(variables?: GetBookmarkedLibraryChaptersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetBookmarkedLibraryChaptersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetBookmarkedLibraryChaptersQuery>({ document: GetBookmarkedLibraryChaptersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetBookmarkedLibraryChapters', 'query', variables);
    },
    GetLibraryInsights(variables?: GetLibraryInsightsQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetLibraryInsightsQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetLibraryInsightsQuery>({ document: GetLibraryInsightsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetLibraryInsights', 'query', variables);
    },
    GetReleaseSample(variables: GetReleaseSampleQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetReleaseSampleQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetReleaseSampleQuery>({ document: GetReleaseSampleDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetReleaseSample', 'query', variables);
    },
    GetLibraryPolicy(variables?: GetLibraryPolicyQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetLibraryPolicyQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetLibraryPolicyQuery>({ document: GetLibraryPolicyDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetLibraryPolicy', 'query', variables);
    },
    SetLibraryPolicy(variables: SetLibraryPolicyMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SetLibraryPolicyMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SetLibraryPolicyMutation>({ document: SetLibraryPolicyDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SetLibraryPolicy', 'mutation', variables);
    },
    SetCollectionPolicy(variables: SetCollectionPolicyMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SetCollectionPolicyMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SetCollectionPolicyMutation>({ document: SetCollectionPolicyDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SetCollectionPolicy', 'mutation', variables);
    },
    StopLibraryUpdate(variables: StopLibraryUpdateMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<StopLibraryUpdateMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<StopLibraryUpdateMutation>({ document: StopLibraryUpdateDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'StopLibraryUpdate', 'mutation', variables);
    },
    GetLibraryUpdateStatus(variables?: GetLibraryUpdateStatusQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetLibraryUpdateStatusQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetLibraryUpdateStatusQuery>({ document: GetLibraryUpdateStatusDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetLibraryUpdateStatus', 'query', variables);
    },
    GetMangaDetails(variables: GetMangaDetailsQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetMangaDetailsQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetMangaDetailsQuery>({ document: GetMangaDetailsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetMangaDetails', 'query', variables);
    },
    GetMangaNotes(variables: GetMangaNotesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetMangaNotesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetMangaNotesQuery>({ document: GetMangaNotesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetMangaNotes', 'query', variables);
    },
    GetMigrationManga(variables: GetMigrationMangaQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetMigrationMangaQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetMigrationMangaQuery>({ document: GetMigrationMangaDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetMigrationManga', 'query', variables);
    },
    GetMigrationChapters(variables: GetMigrationChaptersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetMigrationChaptersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetMigrationChaptersQuery>({ document: GetMigrationChaptersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetMigrationChapters', 'query', variables);
    },
    RefreshMigrationTarget(variables: RefreshMigrationTargetMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RefreshMigrationTargetMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<RefreshMigrationTargetMutation>({ document: RefreshMigrationTargetDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RefreshMigrationTarget', 'mutation', variables);
    },
    GetChapter(variables: GetChapterQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetChapterQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetChapterQuery>({ document: GetChapterDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetChapter', 'query', variables);
    },
    GetReadingChapters(variables: GetReadingChaptersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetReadingChaptersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetReadingChaptersQuery>({ document: GetReadingChaptersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetReadingChapters', 'query', variables);
    },
    RuntimeInfo(variables?: RuntimeInfoQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RuntimeInfoQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RuntimeInfoQuery>({ document: RuntimeInfoDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RuntimeInfo', 'query', variables);
    },
    RuntimeVersion(variables?: RuntimeVersionQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RuntimeVersionQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RuntimeVersionQuery>({ document: RuntimeVersionDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RuntimeVersion', 'query', variables);
    },
    GetServerSettings(variables?: GetServerSettingsQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetServerSettingsQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetServerSettingsQuery>({ document: GetServerSettingsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetServerSettings', 'query', variables);
    },
    GetSourceFilters(variables: GetSourceFiltersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetSourceFiltersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetSourceFiltersQuery>({ document: GetSourceFiltersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetSourceFilters', 'query', variables);
    },
    GetSourcePreferences(variables: GetSourcePreferencesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetSourcePreferencesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetSourcePreferencesQuery>({ document: GetSourcePreferencesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetSourcePreferences', 'query', variables);
    },
    UpdateSourcePreference(variables: UpdateSourcePreferenceMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateSourcePreferenceMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateSourcePreferenceMutation>({ document: UpdateSourcePreferenceDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateSourcePreference', 'mutation', variables);
    },
    GetTrackers(variables?: GetTrackersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetTrackersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetTrackersQuery>({ document: GetTrackersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetTrackers', 'query', variables);
    },
    GetMangaTrackers(variables: GetMangaTrackersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetMangaTrackersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetMangaTrackersQuery>({ document: GetMangaTrackersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetMangaTrackers', 'query', variables);
    },
    SearchTracker(variables: SearchTrackerQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SearchTrackerQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<SearchTrackerQuery>({ document: SearchTrackerDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SearchTracker', 'query', variables);
    },
    BindTrackerWork(variables: BindTrackerWorkMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<BindTrackerWorkMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<BindTrackerWorkMutation>({ document: BindTrackerWorkDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'BindTrackerWork', 'mutation', variables);
    },
    RefreshTrackerRecord(variables: RefreshTrackerRecordMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RefreshTrackerRecordMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<RefreshTrackerRecordMutation>({ document: RefreshTrackerRecordDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RefreshTrackerRecord', 'mutation', variables);
    },
    TrackProgress(variables: TrackProgressMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<TrackProgressMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<TrackProgressMutation>({ document: TrackProgressDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'TrackProgress', 'mutation', variables);
    },
    UnbindTrack(variables: UnbindTrackMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UnbindTrackMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UnbindTrackMutation>({ document: UnbindTrackDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UnbindTrack', 'mutation', variables);
    },
    UpdateTrack(variables: UpdateTrackMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<UpdateTrackMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<UpdateTrackMutation>({ document: UpdateTrackDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'UpdateTrack', 'mutation', variables);
    },
    LogoutTracker(variables: LogoutTrackerMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<LogoutTrackerMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<LogoutTrackerMutation>({ document: LogoutTrackerDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'LogoutTracker', 'mutation', variables);
    },
    GetUpdates(variables?: GetUpdatesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetUpdatesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetUpdatesQuery>({ document: GetUpdatesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetUpdates', 'query', variables);
    },
    GetHistory(variables?: GetHistoryQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetHistoryQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetHistoryQuery>({ document: GetHistoryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetHistory', 'query', variables);
    },
    FindHistoryBookIds(variables: FindHistoryBookIdsQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<FindHistoryBookIdsQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<FindHistoryBookIdsQuery>({ document: FindHistoryBookIdsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'FindHistoryBookIds', 'query', variables);
    }
  };
}
export type Sdk = ReturnType<typeof getSdk>;