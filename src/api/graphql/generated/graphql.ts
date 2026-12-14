/* eslint-disable */
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
import { GraphQLClient, RequestOptions } from 'graphql-request';
import { gql } from '../document';
type GraphQLClientRequestHeaders = RequestOptions['requestHeaders'];
export type AddExtensionStoreInput = {
  clientMutationId?: string | null | undefined;
  indexUrl: string;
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

export enum CbzMediaType {
  Compatible = 'COMPATIBLE',
  Legacy = 'LEGACY',
  Modern = 'MODERN'
}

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
  byType?: SortOrder | null | undefined;
};

export type ClearCachedImagesInput = {
  cachedPages?: boolean | null | undefined;
  cachedThumbnails?: boolean | null | undefined;
  clientMutationId?: string | null | undefined;
  downloadedThumbnails?: boolean | null | undefined;
};

export enum ContentWarning {
  Mixed = 'MIXED',
  Nsfw = 'NSFW',
  Safe = 'SAFE'
}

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

export enum DatabaseType {
  H2 = 'H2',
  Postgresql = 'POSTGRESQL'
}

export type DeleteCategoryInput = {
  categoryId: number;
  clientMutationId?: string | null | undefined;
};

export type DeleteDownloadedChapterInput = {
  clientMutationId?: string | null | undefined;
  id: number;
};

export type DequeueChapterDownloadsInput = {
  clientMutationId?: string | null | undefined;
  ids: Array<number>;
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

export enum DownloadState {
  Downloading = 'DOWNLOADING',
  Error = 'ERROR',
  Finished = 'FINISHED',
  Queued = 'QUEUED'
}

export enum DownloaderState {
  Started = 'STARTED',
  Stopped = 'STOPPED'
}

export type EnqueueChapterDownloadInput = {
  clientMutationId?: string | null | undefined;
  id: number;
};

export type FetchChapterPagesInput = {
  chapterId: number;
  clientMutationId?: string | null | undefined;
  format?: string | null | undefined;
};

export type FetchChaptersInput = {
  clientMutationId?: string | null | undefined;
  mangaId: number;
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

export enum FetchSourceMangaType {
  Latest = 'LATEST',
  Popular = 'POPULAR',
  Search = 'SEARCH'
}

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

export enum IncludeOrExclude {
  Exclude = 'EXCLUDE',
  Include = 'INCLUDE',
  Unset = 'UNSET'
}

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

export type LoginInput = {
  clientMutationId?: string | null | undefined;
  password: string;
  username: string;
};

export type LoginTrackerCredentialsInput = {
  clientMutationId?: string | null | undefined;
  password: string;
  trackerId: number;
  username: string;
};

export type LoginTrackerOAuthInput = {
  callbackUrl: string;
  clientMutationId?: string | null | undefined;
  trackerId: number;
};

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

export enum MangaJobStatus {
  Complete = 'COMPLETE',
  Failed = 'FAILED',
  Pending = 'PENDING',
  Running = 'RUNNING',
  Skipped = 'SKIPPED'
}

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

export type MetaInput = {
  key: string;
  value: string;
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

export type PullKoSyncProgressInput = {
  chapterId: number;
  clientMutationId?: string | null | undefined;
};

export type PushKoSyncProgressInput = {
  chapterId: number;
  clientMutationId?: string | null | undefined;
};

export type RefreshTokenInput = {
  clientMutationId?: string | null | undefined;
  refreshToken: string;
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

export type SearchTrackerInput = {
  query: string;
  trackerId: number;
};

export type SetMangaMetasInput = {
  clientMutationId?: string | null | undefined;
  items: Array<SetMangaMetasItemInput>;
};

export type SetMangaMetasItemInput = {
  mangaIds: Array<number>;
  metas: Array<MetaInput>;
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

export enum SortOrder {
  Asc = 'ASC',
  AscNullsFirst = 'ASC_NULLS_FIRST',
  AscNullsLast = 'ASC_NULLS_LAST',
  Desc = 'DESC',
  DescNullsFirst = 'DESC_NULLS_FIRST',
  DescNullsLast = 'DESC_NULLS_LAST'
}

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

export type StartSyncInput = {
  clientMutationId?: string | null | undefined;
};

export enum StartSyncResult {
  Success = 'SUCCESS',
  SyncDisabled = 'SYNC_DISABLED',
  SyncInProgress = 'SYNC_IN_PROGRESS'
}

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

export type TrackProgressInput = {
  clientMutationId?: string | null | undefined;
  mangaId: number;
};

export enum TriState {
  Exclude = 'EXCLUDE',
  Ignore = 'IGNORE',
  Include = 'INCLUDE'
}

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

export type CreateBackupMutationVariables = Exact<{
  input?: CreateBackupInput | null | undefined;
}>;


export type CreateBackupMutation = { createBackup: { url: string } };

export type RestoreBackupMutationVariables = Exact<{
  backup: unknown;
  flags?: PartialBackupFlagsInput | null | undefined;
}>;


export type RestoreBackupMutation = { restoreBackup: { id: string, status: { state: BackupRestoreState, mangaProgress: number, totalManga: number } | null } };

export type ValidateBackupQueryVariables = Exact<{
  backup: unknown;
}>;


export type ValidateBackupQuery = { validateBackup: { missingSources: Array<{ name: string }>, missingTrackers: Array<{ name: string }> } };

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

export type FetchChaptersMutationVariables = Exact<{
  input: FetchChaptersInput;
}>;


export type FetchChaptersMutation = { fetchChapters: { chapters: Array<{ id: number }> } | null };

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

export type SaveBookNoteRevisionMutationVariables = Exact<{
  input: SetMangaMetasInput;
}>;


export type SaveBookNoteRevisionMutation = { setMangaMetas: { metas: Array<{ mangaId: number, key: string, value: string }> } | null };

export type FetchChapterPagesMutationVariables = Exact<{
  input: FetchChapterPagesInput;
}>;


export type FetchChapterPagesMutation = { fetchChapterPages: { pages: Array<string>, chapter: { id: number, mangaId: number, sourceOrder: number, pageCount: number, isRead: boolean, isBookmarked: boolean, lastPageRead: number, lastReadAt: unknown }, syncConflict: { deviceName: string, remotePage: number } | null } | null };

export type UpdateChapterProgressMutationVariables = Exact<{
  input: UpdateChapterInput;
}>;


export type UpdateChapterProgressMutation = { updateChapter: { chapter: { id: number, isRead: boolean, isBookmarked: boolean, lastPageRead: number, lastReadAt: unknown } } | null };

export type GetRestoreStatusQueryVariables = Exact<{
  id: string;
}>;


export type GetRestoreStatusQuery = { restoreStatus: { state: BackupRestoreState, mangaProgress: number, totalManga: number } | null };

export type BackupScheduleFieldsFragment = { backupInterval: number, backupTime: string, backupTTL: number, autoBackupIncludeManga: boolean, autoBackupIncludeCategories: boolean, autoBackupIncludeChapters: boolean, autoBackupIncludeHistory: boolean, autoBackupIncludeTracking: boolean, autoBackupIncludeClientData: boolean, autoBackupIncludeServerSettings: boolean };

export type BackupScheduleQueryVariables = Exact<{ [key: string]: never; }>;


export type BackupScheduleQuery = { aboutServer: { name: string, version: string }, settings: { backupInterval: number, backupTime: string, backupTTL: number, autoBackupIncludeManga: boolean, autoBackupIncludeCategories: boolean, autoBackupIncludeChapters: boolean, autoBackupIncludeHistory: boolean, autoBackupIncludeTracking: boolean, autoBackupIncludeClientData: boolean, autoBackupIncludeServerSettings: boolean } };

export type SaveBackupScheduleMutationVariables = Exact<{
  input: SetSettingsInput;
}>;


export type SaveBackupScheduleMutation = { setSettings: { settings: { backupInterval: number, backupTime: string, backupTTL: number, autoBackupIncludeManga: boolean, autoBackupIncludeCategories: boolean, autoBackupIncludeChapters: boolean, autoBackupIncludeHistory: boolean, autoBackupIncludeTracking: boolean, autoBackupIncludeClientData: boolean, autoBackupIncludeServerSettings: boolean } } };

export type GetSourcesQueryVariables = Exact<{
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetSourcesQuery = { sources: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: unknown, name: string, lang: string, iconUrl: string, supportsLatest: boolean, isNsfw: boolean, isConfigurable: boolean, extension: { pkgName: string, isInstalled: boolean } }> } };

export type GetCleanupChapterContextQueryVariables = Exact<{
  id: number;
}>;


export type GetCleanupChapterContextQuery = { chapter: { id: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, isRead: boolean, isBookmarked: boolean, isDownloaded: boolean, mangaId: number, manga: { title: string, sourceId: unknown, categories: { nodes: Array<{ id: number }> } } } };

export type ConnectionTestQueryVariables = Exact<{ [key: string]: never; }>;


export type ConnectionTestQuery = { __typename: 'Query', aboutServer: { name: string, version: string } };

export type GetServerDownloadPreferencesQueryVariables = Exact<{ [key: string]: never; }>;


export type GetServerDownloadPreferencesQuery = { settings: { downloadAsCbz: boolean, maxSourcesInParallel: number, autoDownloadNewChapters: boolean, autoDownloadNewChaptersLimit: number, excludeEntryWithUnreadChapters: boolean, autoDownloadIgnoreReUploads: boolean } };

export type SetServerDownloadPreferencesMutationVariables = Exact<{
  input: SetSettingsInput;
}>;


export type SetServerDownloadPreferencesMutation = { setSettings: { settings: { downloadAsCbz: boolean, maxSourcesInParallel: number, autoDownloadNewChapters: boolean, autoDownloadNewChaptersLimit: number, excludeEntryWithUnreadChapters: boolean, autoDownloadIgnoreReUploads: boolean } } };

export type GetDownloadStatusQueryVariables = Exact<{ [key: string]: never; }>;


export type GetDownloadStatusQuery = { downloadStatus: { state: DownloaderState, queue: Array<{ position: number, progress: number, state: DownloadState, tries: number, chapter: { id: number, name: string, chapterNumber: number, uploadDate: unknown }, manga: { id: number, title: string, thumbnailUrl: string | null, sourceId: unknown, source: { name: string } | null } }> } };

export type StartDownloaderMutationVariables = Exact<{
  input: StartDownloaderInput;
}>;


export type StartDownloaderMutation = { startDownloader: { downloadStatus: { state: DownloaderState } } | null };

export type StopDownloaderMutationVariables = Exact<{
  input: StopDownloaderInput;
}>;


export type StopDownloaderMutation = { stopDownloader: { downloadStatus: { state: DownloaderState } } | null };

export type MoveServerDownloadMutationVariables = Exact<{
  input: ReorderChapterDownloadInput;
}>;


export type MoveServerDownloadMutation = { reorderChapterDownload: { downloadStatus: { queue: Array<{ state: DownloadState, position: number, chapter: { id: number } }> } } | null };

export type CancelServerSeriesMutationVariables = Exact<{
  input: DequeueChapterDownloadsInput;
}>;


export type CancelServerSeriesMutation = { dequeueChapterDownloads: { downloadStatus: { queue: Array<{ chapter: { id: number } }> } } | null };

export type GetExtensionStoresQueryVariables = Exact<{ [key: string]: never; }>;


export type GetExtensionStoresQuery = { extensionStores: { totalCount: number, nodes: Array<{ name: string, indexUrl: string, isLegacy: boolean, signingKey: string, badgeLabel: string, contactWebsite: string, contactDiscord: string | null, extensionListUrl: string | null }> } };

export type GetExtensionsQueryVariables = Exact<{
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetExtensionsQuery = { extensions: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ pkgName: string, name: string, lang: string, isNsfw: boolean, isInstalled: boolean, iconUrl: string, versionName: string, versionCodeLong: unknown, hasUpdate: boolean, isObsolete: boolean, contentWarning: ContentWarning, extensionStore: { name: string, indexUrl: string } | null }> } };

export type GetExtensionStateQueryVariables = Exact<{
  pkgName: string;
}>;


export type GetExtensionStateQuery = { extension: { pkgName: string, isInstalled: boolean, hasUpdate: boolean, versionName: string, versionCodeLong: unknown, isObsolete: boolean, extensionStore: { indexUrl: string } | null } };

export type SyncControlsFragment = { syncYomiEnabled: boolean, syncDataManga: boolean, syncDataChapters: boolean, syncDataCategories: boolean, syncDataHistory: boolean, syncDataTracking: boolean, syncInterval: unknown, koreaderSyncChecksumMethod: KoreaderSyncChecksumMethod, koreaderSyncStrategyForward: KoreaderSyncConflictStrategy, koreaderSyncStrategyBackward: KoreaderSyncConflictStrategy, koreaderSyncPercentageTolerance: number };

export type ExternalSyncStatusQueryVariables = Exact<{ [key: string]: never; }>;


export type ExternalSyncStatusQuery = { settings: { syncYomiEnabled: boolean, syncDataManga: boolean, syncDataChapters: boolean, syncDataCategories: boolean, syncDataHistory: boolean, syncDataTracking: boolean, syncInterval: unknown, koreaderSyncChecksumMethod: KoreaderSyncChecksumMethod, koreaderSyncStrategyForward: KoreaderSyncConflictStrategy, koreaderSyncStrategyBackward: KoreaderSyncConflictStrategy, koreaderSyncPercentageTolerance: number }, koSyncStatus: { isLoggedIn: boolean }, lastSyncStatus: { startDate: unknown, endDate: unknown, state: SyncState } | null };

export type SaveSyncControlsMutationVariables = Exact<{
  input: SetSettingsInput;
}>;


export type SaveSyncControlsMutation = { setSettings: { settings: { syncYomiEnabled: boolean, syncDataManga: boolean, syncDataChapters: boolean, syncDataCategories: boolean, syncDataHistory: boolean, syncDataTracking: boolean, syncInterval: unknown, koreaderSyncChecksumMethod: KoreaderSyncChecksumMethod, koreaderSyncStrategyForward: KoreaderSyncConflictStrategy, koreaderSyncStrategyBackward: KoreaderSyncConflictStrategy, koreaderSyncPercentageTolerance: number } } };

export type RequestLibrarySyncMutationVariables = Exact<{
  input: StartSyncInput;
}>;


export type RequestLibrarySyncMutation = { startSync: { result: StartSyncResult } };

export type SendReaderPositionMutationVariables = Exact<{
  input: PushKoSyncProgressInput;
}>;


export type SendReaderPositionMutation = { pushKoSyncProgress: { success: boolean, chapter: { id: number, mangaId: number, lastPageRead: number, isRead: boolean } | null } | null };

export type CheckReaderPositionMutationVariables = Exact<{
  input: PullKoSyncProgressInput;
}>;


export type CheckReaderPositionMutation = { pullKoSyncProgress: { chapter: { id: number, mangaId: number, lastPageRead: number, isRead: boolean, lastReadAt: unknown } | null, syncConflict: { deviceName: string, remotePage: number } | null } | null };

export type GetCategoriesQueryVariables = Exact<{ [key: string]: never; }>;


export type GetCategoriesQuery = { categories: { nodes: Array<{ id: number, name: string, order: number, default: boolean }> } };

export type GetLibraryQueryVariables = Exact<{
  filter?: MangaFilterInput | null | undefined;
  first?: number | null | undefined;
  after?: unknown;
}>;


export type GetLibraryQuery = { mangas: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, title: string, author: string | null, artist: string | null, genre: Array<string>, thumbnailUrl: string | null, unreadCount: number, downloadCount: number, status: MangaStatus, inLibraryAt: unknown, sourceId: unknown, source: { name: string } | null, trackRecords: { totalCount: number }, chapters: { totalCount: number }, latestReadChapter: { lastReadAt: unknown } | null, latestFetchedChapter: { fetchedAt: unknown } | null, latestUploadedChapter: { uploadDate: unknown } | null, lastReadChapter: { id: number, name: string, chapterNumber: number, lastReadAt: unknown, lastPageRead: number, pageCount: number, isRead: boolean } | null, categories: { nodes: Array<{ id: number }> } }> } };

export type GetBookmarkedLibraryChaptersQueryVariables = Exact<{
  after?: unknown;
}>;


export type GetBookmarkedLibraryChaptersQuery = { chapters: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, mangaId: number }> } };

export type YomikuraLibraryIdentityQueryVariables = Exact<{ [key: string]: never; }>;


export type YomikuraLibraryIdentityQuery = { metas: { nodes: Array<{ key: string, value: string }> } };

export type YomikuraCreateLibraryIdentityMutationVariables = Exact<{
  value: string;
}>;


export type YomikuraCreateLibraryIdentityMutation = { setGlobalMeta: { meta: { key: string, value: string } } | null };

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


export type GetLibraryUpdateStatusQuery = { lastUpdateTimestamp: { timestamp: unknown }, libraryUpdateStatus: { jobsInfo: { isRunning: boolean, finishedJobs: number, totalJobs: number, skippedMangasCount: number } } };

export type GetLibraryUpdateResultsQueryVariables = Exact<{ [key: string]: never; }>;


export type GetLibraryUpdateResultsQuery = { libraryUpdateStatus: { jobsInfo: { isRunning: boolean, skippedMangasCount: number }, mangaUpdates: Array<{ status: MangaJobStatus, manga: { id: number, title: string } }> } };

export type GetMangaDetailsQueryVariables = Exact<{
  id: number;
}>;


export type GetMangaDetailsQuery = { manga: { id: number, initialized: boolean, title: string, author: string | null, artist: string | null, description: string | null, thumbnailUrl: string | null, status: MangaStatus, genre: Array<string>, inLibrary: boolean, realUrl: string | null, sourceId: unknown, categories: { nodes: Array<{ id: number }> }, source: { name: string } | null, chapters: { nodes: Array<{ id: number, name: string, chapterNumber: number, sourceOrder: number, isRead: boolean, isBookmarked: boolean, isDownloaded: boolean, lastPageRead: number, pageCount: number, uploadDate: unknown, scanlator: string | null }> } } };

export type GetMangaNotesQueryVariables = Exact<{
  id: number;
}>;


export type GetMangaNotesQuery = { manga: { id: number, meta: Array<{ key: string, value: string }> } };

export type GetMigrationMangaQueryVariables = Exact<{
  id: number;
}>;


export type GetMigrationMangaQuery = { manga: { id: number, title: string, sourceId: unknown, url: string, inLibrary: boolean, trackRecords: { nodes: Array<{ id: number, mangaId: number, trackerId: number, remoteId: unknown, private: boolean, title: string, lastChapterRead: number, status: number, score: number, tracker: { name: string, isLoggedIn: boolean, isTokenExpired: boolean } }> }, categories: { nodes: Array<{ id: number }> } } };

export type GetMigrationChaptersQueryVariables = Exact<{
  mangaId: number;
  after?: unknown;
}>;


export type GetMigrationChaptersQuery = { chapters: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, mangaId: number, name: string, chapterNumber: number, sourceOrder: number, url: string, scanlator: string | null, lastReadAt: unknown, isDownloaded: boolean, pageCount: number, isRead: boolean, isBookmarked: boolean, lastPageRead: number }> } };

export type RefreshMigrationTargetMutationVariables = Exact<{
  input: FetchMangaAndChaptersInput;
}>;


export type RefreshMigrationTargetMutation = { fetchMangaAndChapters: { manga: { id: number }, chapters: Array<{ id: number }> } | null };

export type MigrationCandidatesQueryVariables = Exact<{
  after?: unknown;
}>;


export type MigrationCandidatesQuery = { mangas: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, title: string, description: string | null, sourceId: unknown, trackRecords: { nodes: Array<{ trackerId: number, remoteId: unknown }> } }> } };

export type ProgressUpdateCapabilityQueryVariables = Exact<{ [key: string]: never; }>;


export type ProgressUpdateCapabilityQuery = { __type: { inputFields: Array<{ name: string }> | null } | null };

export type YomikuraProtectedLibraryQueryVariables = Exact<{ [key: string]: never; }>;


export type YomikuraProtectedLibraryQuery = { categories: { nodes: Array<{ id: number }> } };

export type GetChapterQueryVariables = Exact<{
  id: number;
  checkKoReader?: boolean;
}>;


export type GetChapterQuery = { koSyncStatus?: { isLoggedIn: boolean }, chapter: { id: number, url: string, realUrl: string | null, name: string, chapterNumber: number, isRead: boolean, isBookmarked: boolean, scanlator: string | null, uploadDate: unknown, lastPageRead: number, lastReadAt: unknown, pageCount: number, sourceOrder: number, mangaId: number, manga: { title: string, sourceId: unknown, genre: Array<string> } } };

export type GetReadingChaptersQueryVariables = Exact<{
  mangaId: number;
  after?: unknown;
}>;


export type GetReadingChaptersQuery = { chapters: { totalCount: number, pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, mangaId: number, name: string, chapterNumber: number, sourceOrder: number, isRead: boolean, isBookmarked: boolean, isDownloaded: boolean, uploadDate: unknown, scanlator: string | null, lastPageRead: number, pageCount: number }> } };

export type RecoveryBookFieldsFragment = { id: number, title: string, url: string, sourceId: unknown };

export type RecoveryChapterFieldsFragment = { id: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, mangaId: number, url: string, isRead: boolean, isBookmarked: boolean, lastPageRead: number, lastReadAt: unknown, manga: { id: number, title: string, url: string, sourceId: unknown } };

export type RecoverySourceBookQueryVariables = Exact<{
  id: number;
}>;


export type RecoverySourceBookQuery = { manga: { id: number, title: string, url: string, sourceId: unknown } };

export type RecoverySourceChapterQueryVariables = Exact<{
  id: number;
}>;


export type RecoverySourceChapterQuery = { chapter: { id: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, mangaId: number, url: string, isRead: boolean, isBookmarked: boolean, lastPageRead: number, lastReadAt: unknown, manga: { id: number, title: string, url: string, sourceId: unknown } } };

export type RecoveryMatchBookQueryVariables = Exact<{
  source: unknown;
  url: string;
}>;


export type RecoveryMatchBookQuery = { mangas: { nodes: Array<{ id: number, title: string, url: string, sourceId: unknown }>, pageInfo: { hasNextPage: boolean } } };

export type RecoveryMatchChapterQueryVariables = Exact<{
  manga: number;
  url: string;
}>;


export type RecoveryMatchChapterQuery = { chapters: { nodes: Array<{ id: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, mangaId: number, url: string, isRead: boolean, isBookmarked: boolean, lastPageRead: number, lastReadAt: unknown, manga: { id: number, title: string, url: string, sourceId: unknown } }>, pageInfo: { hasNextPage: boolean } } };

export type RuntimeInfoQueryVariables = Exact<{ [key: string]: never; }>;


export type RuntimeInfoQuery = { aboutServer: { version: string, platformInfo: { os: { name: string }, jvm: { javaVersion: string } } } };

export type RuntimeVersionQueryVariables = Exact<{ [key: string]: never; }>;


export type RuntimeVersionQuery = { aboutServer: { version: string } };

export type GetSavedChaptersQueryVariables = Exact<{
  after?: unknown;
}>;


export type GetSavedChaptersQuery = { chapters: { pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, scanlator: string | null, isDownloaded: boolean, mangaId: number, manga: { title: string, sourceId: unknown } }> } };

export type GetRemovalChapterQueryVariables = Exact<{
  id: number;
}>;


export type GetRemovalChapterQuery = { chapter: { id: number, isRead: boolean, name: string, chapterNumber: number, sourceOrder: number, pageCount: number, scanlator: string | null, isDownloaded: boolean, mangaId: number, manga: { title: string, sourceId: unknown } } };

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

export type GetSourceSignInQueryVariables = Exact<{
  id: unknown;
}>;


export type GetSourceSignInQuery = { settings: { kcefEnabled: boolean }, source: { id: unknown, homeUrl: string | null } };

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

export type LoginTrackerCredentialsMutationVariables = Exact<{
  input: LoginTrackerCredentialsInput;
}>;


export type LoginTrackerCredentialsMutation = { loginTrackerCredentials: { isLoggedIn: boolean, tracker: { id: number, isLoggedIn: boolean, isTokenExpired: boolean } } };

export type LoginTrackerOAuthMutationVariables = Exact<{
  input: LoginTrackerOAuthInput;
}>;


export type LoginTrackerOAuthMutation = { loginTrackerOAuth: { isLoggedIn: boolean, tracker: { id: number, isLoggedIn: boolean, isTokenExpired: boolean } } };

export type LibraryLoginMutationVariables = Exact<{
  input: LoginInput;
}>;


export type LibraryLoginMutation = { login: { accessToken: string, refreshToken: string } };

export type RenewLibraryLoginMutationVariables = Exact<{
  input: RefreshTokenInput;
}>;


export type RenewLibraryLoginMutation = { refreshToken: { accessToken: string } };

export type LibraryLoginServerQueryVariables = Exact<{ [key: string]: never; }>;


export type LibraryLoginServerQuery = { aboutServer: { name: string, version: string } };

export type GetUpdatesQueryVariables = Exact<{
  filter?: ChapterFilterInput | null | undefined;
  order?: Array<ChapterOrderInput> | ChapterOrderInput | null | undefined;
  first?: number | null | undefined;
  after?: unknown;
  includeResume?: boolean;
}>;


export type GetUpdatesQuery = { chapters: { pageInfo: { hasNextPage: boolean, endCursor: unknown }, nodes: Array<{ id: number, name: string, chapterNumber: number, isRead: boolean, lastPageRead: number, pageCount: number, isBookmarked: boolean, isDownloaded: boolean, uploadDate: unknown, fetchedAt: unknown, scanlator: string | null, mangaId: number, manga: { id: number, inLibraryAt: unknown, title: string, thumbnailUrl: string | null, categories: { nodes: Array<{ id: number }> }, lastReadChapter?: { id: number, name: string, chapterNumber: number, lastReadAt: unknown, lastPageRead: number, pageCount: number, isRead: boolean } | null } }> } };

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

export const BackupScheduleFieldsFragmentDoc = gql`
    fragment BackupScheduleFields on SettingsType {
  backupInterval
  backupTime
  backupTTL
  autoBackupIncludeManga
  autoBackupIncludeCategories
  autoBackupIncludeChapters
  autoBackupIncludeHistory
  autoBackupIncludeTracking
  autoBackupIncludeClientData
  autoBackupIncludeServerSettings
}
    `;
export const SyncControlsFragmentDoc = gql`
    fragment SyncControls on SettingsType {
  syncYomiEnabled
  syncDataManga
  syncDataChapters
  syncDataCategories
  syncDataHistory
  syncDataTracking
  syncInterval
  koreaderSyncChecksumMethod
  koreaderSyncStrategyForward
  koreaderSyncStrategyBackward
  koreaderSyncPercentageTolerance
}
    `;
export const RecoveryBookFieldsFragmentDoc = gql`
    fragment RecoveryBookFields on MangaType {
  id
  title
  url
  sourceId
}
    `;
export const RecoveryChapterFieldsFragmentDoc = gql`
    fragment RecoveryChapterFields on ChapterType {
  id
  name
  chapterNumber
  sourceOrder
  pageCount
  mangaId
  url
  isRead
  isBookmarked
  lastPageRead
  lastReadAt
  manga {
    ...RecoveryBookFields
  }
}
    ${RecoveryBookFieldsFragmentDoc}`;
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
    mutation RestoreBackup($backup: Upload!, $flags: PartialBackupFlagsInput) {
  restoreBackup(input: {backup: $backup, flags: $flags}) {
    id
    status {
      state
      mangaProgress
      totalManga
    }
  }
}
    `;
export const ValidateBackupDocument = gql`
    query ValidateBackup($backup: Upload!) {
  validateBackup(input: {backup: $backup}) {
    missingSources {
      name
    }
    missingTrackers {
      name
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
export const FetchChaptersDocument = gql`
    mutation FetchChapters($input: FetchChaptersInput!) {
  fetchChapters(input: $input) {
    chapters {
      id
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
export const SaveBookNoteRevisionDocument = gql`
    mutation SaveBookNoteRevision($input: SetMangaMetasInput!) {
  setMangaMetas(input: $input) {
    metas {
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
    chapter {
      id
      mangaId
      sourceOrder
      pageCount
      isRead
      isBookmarked
      lastPageRead
      lastReadAt
    }
    syncConflict {
      deviceName
      remotePage
    }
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
export const BackupScheduleDocument = gql`
    query BackupSchedule {
  aboutServer {
    name
    version
  }
  settings {
    ...BackupScheduleFields
  }
}
    ${BackupScheduleFieldsFragmentDoc}`;
export const SaveBackupScheduleDocument = gql`
    mutation SaveBackupSchedule($input: SetSettingsInput!) {
  setSettings(input: $input) {
    settings {
      ...BackupScheduleFields
    }
  }
}
    ${BackupScheduleFieldsFragmentDoc}`;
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
      sourceId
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
  aboutServer {
    name
    version
  }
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
        uploadDate
      }
      manga {
        id
        title
        thumbnailUrl
        sourceId
        source {
          name
        }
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
export const CancelServerSeriesDocument = gql`
    mutation CancelServerSeries($input: DequeueChapterDownloadsInput!) {
  dequeueChapterDownloads(input: $input) {
    downloadStatus {
      queue {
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
      versionCodeLong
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
    versionCodeLong
    isObsolete
    extensionStore {
      indexUrl
    }
  }
}
    `;
export const ExternalSyncStatusDocument = gql`
    query ExternalSyncStatus {
  settings {
    ...SyncControls
  }
  koSyncStatus {
    isLoggedIn
  }
  lastSyncStatus {
    startDate
    endDate
    state
  }
}
    ${SyncControlsFragmentDoc}`;
export const SaveSyncControlsDocument = gql`
    mutation SaveSyncControls($input: SetSettingsInput!) {
  setSettings(input: $input) {
    settings {
      ...SyncControls
    }
  }
}
    ${SyncControlsFragmentDoc}`;
export const RequestLibrarySyncDocument = gql`
    mutation RequestLibrarySync($input: StartSyncInput!) {
  startSync(input: $input) {
    result
  }
}
    `;
export const SendReaderPositionDocument = gql`
    mutation SendReaderPosition($input: PushKoSyncProgressInput!) {
  pushKoSyncProgress(input: $input) {
    success
    chapter {
      id
      mangaId
      lastPageRead
      isRead
    }
  }
}
    `;
export const CheckReaderPositionDocument = gql`
    mutation CheckReaderPosition($input: PullKoSyncProgressInput!) {
  pullKoSyncProgress(input: $input) {
    chapter {
      id
      mangaId
      lastPageRead
      isRead
      lastReadAt
    }
    syncConflict {
      deviceName
      remotePage
    }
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
      default
    }
  }
}
    `;
export const GetLibraryDocument = gql`
    query GetLibrary($filter: MangaFilterInput, $first: Int, $after: Cursor) {
  mangas(
    filter: $filter
    first: $first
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
      title
      author
      artist
      genre
      thumbnailUrl
      unreadCount
      downloadCount
      status
      inLibraryAt
      sourceId
      source {
        name
      }
      trackRecords {
        totalCount
      }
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
        name
        chapterNumber
        lastReadAt
        lastPageRead
        pageCount
        isRead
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
export const YomikuraLibraryIdentityDocument = gql`
    query YomikuraLibraryIdentity {
  metas(condition: {key: "yomikura.library.identity.v1"}, first: 2) {
    nodes {
      key
      value
    }
  }
}
    `;
export const YomikuraCreateLibraryIdentityDocument = gql`
    mutation YomikuraCreateLibraryIdentity($value: String!) {
  setGlobalMeta(
    input: {meta: {key: "yomikura.library.identity.v1", value: $value}}
  ) {
    meta {
      key
      value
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
  lastUpdateTimestamp {
    timestamp
  }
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
export const GetLibraryUpdateResultsDocument = gql`
    query GetLibraryUpdateResults {
  libraryUpdateStatus {
    jobsInfo {
      isRunning
      skippedMangasCount
    }
    mangaUpdates {
      status
      manga {
        id
        title
      }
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
    sourceId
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
    url
    trackRecords {
      nodes {
        id
        mangaId
        trackerId
        remoteId
        private
        title
        lastChapterRead
        status
        score
        tracker {
          name
          isLoggedIn
          isTokenExpired
        }
      }
    }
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
      url
      scanlator
      lastReadAt
      isDownloaded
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
export const MigrationCandidatesDocument = gql`
    query MigrationCandidates($after: Cursor) {
  mangas(
    filter: {inLibrary: {equalTo: true}}
    first: 100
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
      title
      description
      sourceId
      trackRecords {
        nodes {
          trackerId
          remoteId
        }
      }
    }
  }
}
    `;
export const ProgressUpdateCapabilityDocument = gql`
    query ProgressUpdateCapability {
  __type(name: "UpdateChapterInput") {
    inputFields {
      name
    }
  }
}
    `;
export const YomikuraProtectedLibraryDocument = gql`
    query YomikuraProtectedLibrary {
  categories(first: 1) {
    nodes {
      id
    }
  }
}
    `;
export const GetChapterDocument = gql`
    query GetChapter($id: Int!, $checkKoReader: Boolean! = false) {
  koSyncStatus @include(if: $checkKoReader) {
    isLoggedIn
  }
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
      genre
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
export const RecoverySourceBookDocument = gql`
    query RecoverySourceBook($id: Int!) {
  manga(id: $id) {
    ...RecoveryBookFields
  }
}
    ${RecoveryBookFieldsFragmentDoc}`;
export const RecoverySourceChapterDocument = gql`
    query RecoverySourceChapter($id: Int!) {
  chapter(id: $id) {
    ...RecoveryChapterFields
  }
}
    ${RecoveryChapterFieldsFragmentDoc}`;
export const RecoveryMatchBookDocument = gql`
    query RecoveryMatchBook($source: LongString!, $url: String!) {
  mangas(first: 2, condition: {sourceId: $source, url: $url, inLibrary: true}) {
    nodes {
      ...RecoveryBookFields
    }
    pageInfo {
      hasNextPage
    }
  }
}
    ${RecoveryBookFieldsFragmentDoc}`;
export const RecoveryMatchChapterDocument = gql`
    query RecoveryMatchChapter($manga: Int!, $url: String!) {
  chapters(first: 2, condition: {mangaId: $manga, url: $url}) {
    nodes {
      ...RecoveryChapterFields
    }
    pageInfo {
      hasNextPage
    }
  }
}
    ${RecoveryChapterFieldsFragmentDoc}`;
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
export const GetSavedChaptersDocument = gql`
    query GetSavedChapters($after: Cursor) {
  chapters(
    filter: {isDownloaded: {equalTo: true}}
    first: 100
    after: $after
    order: [{by: ID, byType: ASC}]
  ) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      id
      name
      chapterNumber
      sourceOrder
      pageCount
      scanlator
      isDownloaded
      mangaId
      manga {
        title
        sourceId
      }
    }
  }
}
    `;
export const GetRemovalChapterDocument = gql`
    query GetRemovalChapter($id: Int!) {
  chapter(id: $id) {
    id
    isRead
    name
    chapterNumber
    sourceOrder
    pageCount
    scanlator
    isDownloaded
    mangaId
    manga {
      title
      sourceId
    }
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
export const GetSourceSignInDocument = gql`
    query GetSourceSignIn($id: LongString!) {
  settings {
    kcefEnabled
  }
  source(id: $id) {
    id
    homeUrl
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
export const LoginTrackerCredentialsDocument = gql`
    mutation LoginTrackerCredentials($input: LoginTrackerCredentialsInput!) {
  loginTrackerCredentials(input: $input) {
    isLoggedIn
    tracker {
      id
      isLoggedIn
      isTokenExpired
    }
  }
}
    `;
export const LoginTrackerOAuthDocument = gql`
    mutation LoginTrackerOAuth($input: LoginTrackerOAuthInput!) {
  loginTrackerOAuth(input: $input) {
    isLoggedIn
    tracker {
      id
      isLoggedIn
      isTokenExpired
    }
  }
}
    `;
export const LibraryLoginDocument = gql`
    mutation LibraryLogin($input: LoginInput!) {
  login(input: $input) {
    accessToken
    refreshToken
  }
}
    `;
export const RenewLibraryLoginDocument = gql`
    mutation RenewLibraryLogin($input: RefreshTokenInput!) {
  refreshToken(input: $input) {
    accessToken
  }
}
    `;
export const LibraryLoginServerDocument = gql`
    query LibraryLoginServer {
  aboutServer {
    name
    version
  }
}
    `;
export const GetUpdatesDocument = gql`
    query GetUpdates($filter: ChapterFilterInput, $order: [ChapterOrderInput!], $first: Int, $after: Cursor, $includeResume: Boolean! = false) {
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
      isBookmarked
      isDownloaded
      uploadDate
      fetchedAt
      scanlator
      mangaId
      manga {
        id
        categories {
          nodes {
            id
          }
        }
        inLibraryAt
        title
        thumbnailUrl
        lastReadChapter @include(if: $includeResume) {
          id
          name
          chapterNumber
          lastReadAt
          lastPageRead
          pageCount
          isRead
        }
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
    ValidateBackup(variables: ValidateBackupQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ValidateBackupQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<ValidateBackupQuery>({ document: ValidateBackupDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ValidateBackup', 'query', variables);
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
    FetchChapters(variables: FetchChaptersMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<FetchChaptersMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<FetchChaptersMutation>({ document: FetchChaptersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'FetchChapters', 'mutation', variables);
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
    SaveBookNoteRevision(variables: SaveBookNoteRevisionMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SaveBookNoteRevisionMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SaveBookNoteRevisionMutation>({ document: SaveBookNoteRevisionDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SaveBookNoteRevision', 'mutation', variables);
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
    BackupSchedule(variables?: BackupScheduleQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<BackupScheduleQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<BackupScheduleQuery>({ document: BackupScheduleDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'BackupSchedule', 'query', variables);
    },
    SaveBackupSchedule(variables: SaveBackupScheduleMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SaveBackupScheduleMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SaveBackupScheduleMutation>({ document: SaveBackupScheduleDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SaveBackupSchedule', 'mutation', variables);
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
    MoveServerDownload(variables: MoveServerDownloadMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<MoveServerDownloadMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<MoveServerDownloadMutation>({ document: MoveServerDownloadDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'MoveServerDownload', 'mutation', variables);
    },
    CancelServerSeries(variables: CancelServerSeriesMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<CancelServerSeriesMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<CancelServerSeriesMutation>({ document: CancelServerSeriesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'CancelServerSeries', 'mutation', variables);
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
    ExternalSyncStatus(variables?: ExternalSyncStatusQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ExternalSyncStatusQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<ExternalSyncStatusQuery>({ document: ExternalSyncStatusDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ExternalSyncStatus', 'query', variables);
    },
    SaveSyncControls(variables: SaveSyncControlsMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SaveSyncControlsMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SaveSyncControlsMutation>({ document: SaveSyncControlsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SaveSyncControls', 'mutation', variables);
    },
    RequestLibrarySync(variables: RequestLibrarySyncMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RequestLibrarySyncMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<RequestLibrarySyncMutation>({ document: RequestLibrarySyncDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RequestLibrarySync', 'mutation', variables);
    },
    SendReaderPosition(variables: SendReaderPositionMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<SendReaderPositionMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<SendReaderPositionMutation>({ document: SendReaderPositionDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'SendReaderPosition', 'mutation', variables);
    },
    CheckReaderPosition(variables: CheckReaderPositionMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<CheckReaderPositionMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<CheckReaderPositionMutation>({ document: CheckReaderPositionDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'CheckReaderPosition', 'mutation', variables);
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
    YomikuraLibraryIdentity(variables?: YomikuraLibraryIdentityQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<YomikuraLibraryIdentityQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<YomikuraLibraryIdentityQuery>({ document: YomikuraLibraryIdentityDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'YomikuraLibraryIdentity', 'query', variables);
    },
    YomikuraCreateLibraryIdentity(variables: YomikuraCreateLibraryIdentityMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<YomikuraCreateLibraryIdentityMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<YomikuraCreateLibraryIdentityMutation>({ document: YomikuraCreateLibraryIdentityDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'YomikuraCreateLibraryIdentity', 'mutation', variables);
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
    GetLibraryUpdateResults(variables?: GetLibraryUpdateResultsQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetLibraryUpdateResultsQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetLibraryUpdateResultsQuery>({ document: GetLibraryUpdateResultsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetLibraryUpdateResults', 'query', variables);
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
    MigrationCandidates(variables?: MigrationCandidatesQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<MigrationCandidatesQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<MigrationCandidatesQuery>({ document: MigrationCandidatesDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'MigrationCandidates', 'query', variables);
    },
    ProgressUpdateCapability(variables?: ProgressUpdateCapabilityQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<ProgressUpdateCapabilityQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<ProgressUpdateCapabilityQuery>({ document: ProgressUpdateCapabilityDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'ProgressUpdateCapability', 'query', variables);
    },
    YomikuraProtectedLibrary(variables?: YomikuraProtectedLibraryQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<YomikuraProtectedLibraryQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<YomikuraProtectedLibraryQuery>({ document: YomikuraProtectedLibraryDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'YomikuraProtectedLibrary', 'query', variables);
    },
    GetChapter(variables: GetChapterQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetChapterQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetChapterQuery>({ document: GetChapterDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetChapter', 'query', variables);
    },
    GetReadingChapters(variables: GetReadingChaptersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetReadingChaptersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetReadingChaptersQuery>({ document: GetReadingChaptersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetReadingChapters', 'query', variables);
    },
    RecoverySourceBook(variables: RecoverySourceBookQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RecoverySourceBookQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RecoverySourceBookQuery>({ document: RecoverySourceBookDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RecoverySourceBook', 'query', variables);
    },
    RecoverySourceChapter(variables: RecoverySourceChapterQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RecoverySourceChapterQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RecoverySourceChapterQuery>({ document: RecoverySourceChapterDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RecoverySourceChapter', 'query', variables);
    },
    RecoveryMatchBook(variables: RecoveryMatchBookQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RecoveryMatchBookQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RecoveryMatchBookQuery>({ document: RecoveryMatchBookDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RecoveryMatchBook', 'query', variables);
    },
    RecoveryMatchChapter(variables: RecoveryMatchChapterQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RecoveryMatchChapterQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RecoveryMatchChapterQuery>({ document: RecoveryMatchChapterDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RecoveryMatchChapter', 'query', variables);
    },
    RuntimeInfo(variables?: RuntimeInfoQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RuntimeInfoQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RuntimeInfoQuery>({ document: RuntimeInfoDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RuntimeInfo', 'query', variables);
    },
    RuntimeVersion(variables?: RuntimeVersionQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RuntimeVersionQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<RuntimeVersionQuery>({ document: RuntimeVersionDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RuntimeVersion', 'query', variables);
    },
    GetSavedChapters(variables?: GetSavedChaptersQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetSavedChaptersQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetSavedChaptersQuery>({ document: GetSavedChaptersDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetSavedChapters', 'query', variables);
    },
    GetRemovalChapter(variables: GetRemovalChapterQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetRemovalChapterQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetRemovalChapterQuery>({ document: GetRemovalChapterDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetRemovalChapter', 'query', variables);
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
    GetSourceSignIn(variables: GetSourceSignInQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<GetSourceSignInQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<GetSourceSignInQuery>({ document: GetSourceSignInDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'GetSourceSignIn', 'query', variables);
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
    LoginTrackerCredentials(variables: LoginTrackerCredentialsMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<LoginTrackerCredentialsMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<LoginTrackerCredentialsMutation>({ document: LoginTrackerCredentialsDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'LoginTrackerCredentials', 'mutation', variables);
    },
    LoginTrackerOAuth(variables: LoginTrackerOAuthMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<LoginTrackerOAuthMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<LoginTrackerOAuthMutation>({ document: LoginTrackerOAuthDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'LoginTrackerOAuth', 'mutation', variables);
    },
    LibraryLogin(variables: LibraryLoginMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<LibraryLoginMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<LibraryLoginMutation>({ document: LibraryLoginDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'LibraryLogin', 'mutation', variables);
    },
    RenewLibraryLogin(variables: RenewLibraryLoginMutationVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<RenewLibraryLoginMutation> {
      return withWrapper((wrappedRequestHeaders) => client.request<RenewLibraryLoginMutation>({ document: RenewLibraryLoginDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'RenewLibraryLogin', 'mutation', variables);
    },
    LibraryLoginServer(variables?: LibraryLoginServerQueryVariables, requestHeaders?: GraphQLClientRequestHeaders, signal?: RequestInit['signal']): Promise<LibraryLoginServerQuery> {
      return withWrapper((wrappedRequestHeaders) => client.request<LibraryLoginServerQuery>({ document: LibraryLoginServerDocument, variables, requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders }, signal }), 'LibraryLoginServer', 'query', variables);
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