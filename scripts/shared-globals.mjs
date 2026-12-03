// Q-84: names one app script uses from another (they share one global scope), by the file that declares them.
// test/no-undef.test.mjs fails if a name here is no longer declared in that file, so deleting a declaration cannot
// hide behind this list. Add a name here only when you add it to the file that declares it.
export const SHARED = {
  "src/boot-guard.js": [
    "bootGuardDone", "showBootError",
  ],
  "src/shared/safe-helpers.js": [
    "brandChampionTitle", "brandName", "brandWordmark",
  ],
  "src/constants.js": [
    "BAR_OPTIONS", "CATEGORY_COLORS", "CATEGORY_LABELS", "FIELD_MAX", "LIMITS", "MOVEMENTS", "MOVEMENT_CATEGORIES",
    "MOVEMENT_HE", "PLATE_DEFS", "SAFE", "STANDARD_REPS", "WOD_LIBRARY", "WOD_MOVEMENT_TAGS", "WOD_MOVE_CATEGORIES",
    "WOD_MOVE_CATEGORIES_WITH_WEIGHT", "WOD_SCORE_TYPES", "bag", "catColor", "catLabel", "cleanISODate", "cleanId",
    "cleanMultilineStr", "cleanNum", "cleanStr", "cleanTs", "cssSel", "esc", "uid",
  ],
  "src/format.js": [
    "estimate1RM", "fmtDate", "formatDuration", "localISODate", "todayISO",
  ],
  "src/sanitize.js": [
    "sanitizeBodyweight", "sanitizeCustomWod", "sanitizeEntry", "sanitizeList", "sanitizeMeasureType",
    "sanitizeMeasurement", "sanitizeMovement", "sanitizeWodEntry", "sanitizeWodMovementTag",
  ],
  "src/db.js": [
    "dbAddCustomWod", "dbAddMeasureType", "dbAddMovement", "dbAddWodMovementTag", "dbChannel", "dbClear",
    "dbClearBodyweight", "dbClearCustomWods", "dbClearMeasureTypes", "dbClearMeasurements", "dbClearMovements",
    "dbClearSettings", "dbClearWodEntries", "dbClearWodMovementTags", "dbDelete", "dbDeleteCustomWod",
    "dbDeleteMeasureType", "dbDeleteMeasurement", "dbDeleteWodEntry", "dbGetAllSettings", "dbGetSetting", "dbIdle",
    "dbImportAll", "dbLoadAll", "dbLoadBodyweight", "dbLoadCustomWods", "dbLoadMeasureTypes", "dbLoadMeasurements",
    "dbLoadMovements", "dbLoadWodEntries", "dbLoadWodMovementTags", "dbPut", "dbPutBodyweight", "dbPutMeasurement",
    "dbPutWodEntry", "dbSetSetting",
  ],
  "app.js": [
    "APP_VERSION", "deferredInstallPrompt", "emptyStateHtml", "installApp", "openClubLineSheet", "setMemberName", "triggerImport",
    "ICONS", "askAppConfirm", "bidiText", "bodyweightEntries", "buildBackupPayload", "clubDaySummary",
    "downloadBackup", "hasAnyMemberData", "importBackupData", "isIOSDevice", "isStandalone", "measureEntries",
    "releaseScrollLockIfLastDialog", "render", "showToast", "tab", "totalLoggedEntries", "transferDeviceId",
    "transferPrefs", "userName",
  ],
};
