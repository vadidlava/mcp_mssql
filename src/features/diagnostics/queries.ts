/**
 * T-SQL text for this feature. It is static data, so the class is a namespace:
 * the SQL stays byte-identical while call sites share one spelling.
 */
export class DiagnosticsQueries {
    static readonly SERVER_PROPERTIES_SQL = `
  SELECT
    CAST(SERVERPROPERTY('ServerName') AS nvarchar(256)) AS server_name,
    CAST(SERVERPROPERTY('MachineName') AS nvarchar(256)) AS machine_name,
    CAST(SERVERPROPERTY('InstanceName') AS nvarchar(256)) AS instance_name,
    CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS product_version,
    CAST(SERVERPROPERTY('ProductLevel') AS nvarchar(128)) AS product_level,
    CAST(SERVERPROPERTY('Edition') AS nvarchar(256)) AS edition,
    CAST(SERVERPROPERTY('EngineEdition') AS int) AS engine_edition,
    CAST(SERVERPROPERTY('IsIntegratedSecurityOnly') AS int) AS windows_auth_only,
    DB_NAME() AS database_name,
    SUSER_SNAME() AS login_name,
    GETUTCDATE() AS server_utc`;

    static readonly SERVER_DMV_SQL = `
  SELECT
    sqlserver_start_time,
    DATEDIFF(MINUTE, sqlserver_start_time, GETDATE()) AS uptime_minutes,
    cpu_count,
    scheduler_count,
    CAST(physical_memory_kb / 1024 AS bigint) AS physical_memory_mb,
    CAST(committed_target_kb / 1024 AS bigint) AS committed_target_mb
  FROM sys.dm_os_sys_info`;

    static readonly DATABASE_HEALTH_SQL = `
  SELECT
    d.name,
    d.database_id,
    d.state_desc,
    d.recovery_model_desc,
    d.log_reuse_wait_desc,
    d.is_read_only,
    d.create_date,
    d.compatibility_level,
    mf.file_id,
    mf.type_desc AS file_type,
    mf.name AS logical_name,
    mf.physical_name,
    CAST(mf.size * 8.0 / 1024 AS decimal(18, 2)) AS size_mb,
    CAST(FILEPROPERTY(mf.name, 'SpaceUsed') * 8.0 / 1024 AS decimal(18, 2)) AS used_mb
  FROM sys.databases AS d
  LEFT JOIN sys.master_files AS mf ON mf.database_id = d.database_id
  WHERE (@database IS NULL OR d.name = @database)
  ORDER BY d.name, mf.file_id`;

    static readonly LAST_BACKUP_SQL = `
  SELECT database_name, MAX(backup_finish_date) AS last_backup_finish
  FROM msdb.dbo.backupset
  WHERE (@database IS NULL OR database_name = @database)
  GROUP BY database_name
  ORDER BY database_name`;

    static readonly ACTIVITY_SQL = `
  SELECT TOP (@limit)
    s.session_id,
    s.login_name,
    s.host_name,
    s.program_name,
    s.status AS session_status,
    s.database_id,
    DB_NAME(s.database_id) AS database_name,
    r.status AS request_status,
    r.command,
    r.cpu_time,
    r.total_elapsed_time,
    r.reads,
    r.writes,
    r.logical_reads,
    r.wait_type,
    r.wait_time,
    r.wait_resource,
    r.blocking_session_id,
    r.open_transaction_count,
    SUBSTRING(
      st.text,
      (r.statement_start_offset / 2) + 1,
      ((CASE r.statement_end_offset WHEN -1 THEN DATALENGTH(st.text) ELSE r.statement_end_offset END - r.statement_start_offset) / 2) + 1
    ) AS current_statement
  FROM sys.dm_exec_sessions AS s
  LEFT JOIN sys.dm_exec_requests AS r ON r.session_id = s.session_id
  OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) AS st
  WHERE s.is_user_process = 1
    AND (@includeIdle = 1 OR r.session_id IS NOT NULL)
  ORDER BY ISNULL(r.cpu_time, 0) DESC, s.session_id`;

    static readonly BLOCKING_SQL = `
  SELECT
    r.session_id,
    r.blocking_session_id,
    r.wait_type,
    r.wait_time,
    r.wait_resource,
    DB_NAME(r.database_id) AS database_name
  FROM sys.dm_exec_requests AS r
  WHERE r.blocking_session_id <> 0
  ORDER BY r.blocking_session_id, r.session_id`;

    static topQueriesSql(orderBy: string): string {
        return `
    SELECT TOP (@limit)
      qs.execution_count,
      CAST(qs.total_worker_time / 1000.0 AS decimal(18, 2)) AS total_cpu_ms,
      CAST(qs.total_elapsed_time / 1000.0 AS decimal(18, 2)) AS total_elapsed_ms,
      qs.total_logical_reads,
      qs.total_logical_writes,
      qs.total_physical_reads,
      qs.last_execution_time,
      DB_NAME(st.dbid) AS database_name,
      OBJECT_NAME(st.objectid, st.dbid) AS object_name,
      SUBSTRING(st.text, 1, 4000) AS query_text
    FROM sys.dm_exec_query_stats AS qs
    CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) AS st
    WHERE (@database IS NULL OR st.dbid = DB_ID(@database))
    ORDER BY ${orderBy} DESC`;
    }

    static readonly WAITS_SQL = `
  SELECT TOP (@limit)
    wait_type,
    waiting_tasks_count,
    wait_time_ms,
    CAST(wait_time_ms * 100.0 / NULLIF(SUM(wait_time_ms) OVER (), 0) AS decimal(5, 2)) AS [percent],
    max_wait_time_ms,
    signal_wait_time_ms
  FROM sys.dm_os_wait_stats
  WHERE wait_type NOT IN (
    'BROKER_EVENTHANDLER', 'BROKER_RECEIVE_WAITFOR', 'BROKER_TASK_STOP', 'BROKER_TO_FLUSH',
    'BROKER_TRANSMITTER', 'CHECKPOINT_QUEUE', 'CHKPT', 'CLR_AUTO_EVENT', 'CLR_MANUAL_EVENT',
    'CLR_SEMAPHORE', 'DBMIRROR_DBM_EVENT', 'DBMIRROR_EVENTS_QUEUE', 'DBMIRROR_WORKER_QUEUE',
    'DBMIRRORING_CMD', 'DIRTY_PAGE_POLL', 'DISPATCHER_QUEUE_SEMAPHORE', 'EXECSYNC', 'FSAGENT',
    'FT_IFTS_SCHEDULER_IDLE_WAIT', 'HADR_FILESTREAM_IOMGR_IOCOMPLETION', 'HADR_LOGCAPTURE_WAIT',
    'HADR_NOTIFICATION_DEQUEUE', 'HADR_TIMER_TASK', 'HADR_WORK_QUEUE', 'KSOURCE_WAKEUP',
    'LAZYWRITER_SLEEP', 'LOGMGR_QUEUE', 'MEMORY_ALLOCATION_EXT', 'ONDEMAND_TASK_QUEUE',
    'PREEMPTIVE_OS_AUTHENTICATIONOPS', 'PREEMPTIVE_OS_AUTHORIZATIONOPS', 'PREEMPTIVE_OS_COMOPS',
    'PREEMPTIVE_OS_CRYPTOPS', 'PREEMPTIVE_OS_GETPROCADDRESS', 'PREEMPTIVE_OS_GETVOLUMEPATHNAME',
    'PREEMPTIVE_OS_LIBRARYOPS', 'PREEMPTIVE_OS_NETVALIDATEPASSWORDPOLICY', 'PREEMPTIVE_OS_PIPEOPS',
    'PREEMPTIVE_OS_SECURITYOPSS', 'PREEMPTIVE_OS_VERIFYSIGNATURE', 'PREEMPTIVE_OS_WAITFORSINGLEOBJECT',
    'PREEMPTIVE_XE_GETTARGETSTATE', 'PWAIT_ALL_COMPONENTS_INITIALIZED', 'PWAIT_DIRECTLOGCONSUMER_GETNEXT',
    'QDS_PERSIST_TASK_MAIN_LOOP_SLEEP', 'QDS_ASYNC_QUEUE', 'QDS_CLEANUP_STALE_QUERIES_TASK_MAIN_LOOP_SLEEP',
    'REQUEST_FOR_DEADLOCK_SEARCH', 'RESOURCE_QUEUE', 'SERVER_IDLE_CHECK', 'SLEEP_BPOOL_FLUSH',
    'SLEEP_DBSTARTUP', 'SLEEP_DCOMSTARTUP', 'SLEEP_MASTERDBREADY', 'SLEEP_MASTERMDREADY',
    'SLEEP_MASTERUPGRADED', 'SLEEP_MSDBSTARTUP', 'SLEEP_SYSTEMTASK', 'SLEEP_TASK',
    'SLEEP_TEMPDBSTARTUP', 'SNI_HTTP_ACCEPT', 'SP_SERVER_DIAGNOSTICS_SLEEP', 'SQLTRACE_BUFFER_FLUSH',
    'SQLTRACE_INCREMENTAL_FLUSH_SLEEP', 'SQLTRACE_WAIT_ENTRIES', 'WAIT_FOR_RESULTS', 'WAITFOR',
    'WAITFOR_TASKSHUTDOWN', 'WAIT_XTP_RECOVERY', 'WAIT_XTP_HOST_WAIT', 'XE_DISPATCHER_WAIT',
    'XE_TIMER_EVENT', 'XE_LIVE_TARGET_TVF'
  )
  ORDER BY wait_time_ms DESC`;

    static readonly MISSING_INDEXES_SQL = `
  SELECT TOP (@limit)
    DB_NAME(mid.database_id) AS database_name,
    OBJECT_SCHEMA_NAME(mid.object_id, mid.database_id) AS schema_name,
    OBJECT_NAME(mid.object_id, mid.database_id) AS table_name,
    CAST(migs.avg_total_user_cost * migs.avg_user_impact * (migs.user_seeks + migs.user_scans) AS decimal(18, 2)) AS improvement_score,
    migs.user_seeks,
    migs.user_scans,
    migs.avg_total_user_cost,
    migs.avg_user_impact,
    mid.equality_columns,
    mid.inequality_columns,
    mid.included_columns
  FROM sys.dm_db_missing_index_details AS mid
  JOIN sys.dm_db_missing_index_groups AS mig ON mig.index_handle = mid.index_handle
  JOIN sys.dm_db_missing_index_group_stats AS migs ON migs.group_handle = mig.index_group_handle
  WHERE (@database IS NULL OR DB_NAME(mid.database_id) = @database)
  ORDER BY improvement_score DESC`;

    static readonly INDEX_USAGE_SQL = `
  SELECT TOP (@limit)
    DB_NAME() AS database_name,
    OBJECT_SCHEMA_NAME(i.object_id) AS schema_name,
    OBJECT_NAME(i.object_id) AS table_name,
    i.name AS index_name,
    i.type_desc,
    ISNULL(s.user_seeks, 0) AS user_seeks,
    ISNULL(s.user_scans, 0) AS user_scans,
    ISNULL(s.user_lookups, 0) AS user_lookups,
    ISNULL(s.user_updates, 0) AS user_updates,
    s.last_user_seek,
    s.last_user_scan,
    s.last_user_lookup,
    s.last_user_update
  FROM sys.indexes AS i
  LEFT JOIN sys.dm_db_index_usage_stats AS s
    ON s.object_id = i.object_id AND s.index_id = i.index_id AND s.database_id = DB_ID()
  WHERE i.index_id > 0
    AND i.is_hypothetical = 0
    AND OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
  ORDER BY ISNULL(s.user_seeks, 0) + ISNULL(s.user_scans, 0) + ISNULL(s.user_lookups, 0) DESC`;
}
