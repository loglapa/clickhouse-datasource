import { generateSql } from 'data/sqlGenerator';
import { getQueryOptionsFromSql, isDateTimeType, isDateType, isJsonType, isNumberType } from './utils';
import {
  AggregateType,
  BuilderMode,
  ColumnHint,
  DateFilterWithoutValue,
  FilterOperator,
  MultiFilter,
  OrderByDirection,
  QueryBuilderOptions,
  QueryType,
  StringFilter,
} from 'types/queryBuilder';
import { Datasource } from 'data/CHDatasource';
import otel from 'otel';

describe('isDateType', () => {
  it('returns true for Date type', () => {
    expect(isDateType('Date')).toBe(true);
    expect(isDateType('date')).toBe(true);
  });
  it('returns true for Nullable(Date) type', () => {
    expect(isDateType('Nullable(Date)')).toBe(true);
  });

  it('returns true for Date32 type', () => {
    expect(isDateType('Date32')).toBe(true);
    expect(isDateType('date32')).toBe(true);
  });
  it('returns true for Nullable(Date) type', () => {
    expect(isDateType('Nullable(Date32)')).toBe(true);
  });

  it('returns true for Datetime type', () => {
    expect(isDateType('Datetime')).toBe(true);
    expect(isDateType('datetime')).toBe(true);
    expect(isDateType("DateTime('Asia/Istanbul')")).toBe(true);
  });
  it('returns true for Nullable(Date) type', () => {
    expect(isDateType("Nullable(DateTime('Asia/Istanbul'))")).toBe(true);
  });

  it('returns true for Datetime64 type', () => {
    expect(isDateType('Datetime64(3)')).toBe(true);
    expect(isDateType('datetime64(3)')).toBe(true);
    expect(isDateType("Datetime64(3, 'Asia/Istanbul')")).toBe(true);
  });
  it('returns true for Nullable(Date) type', () => {
    expect(isDateType("Nullable(Datetime64(3, 'Asia/Istanbul'))")).toBe(true);
  });

  it('returns false for other types', () => {
    expect(isDateType('boolean')).toBe(false);
    expect(isDateType('Boolean')).toBe(false);
  });
});

describe('isDateTimeType', () => {
  it('returns true for DateTime type', () => {
    expect(isDateTimeType('DateTime')).toBe(true);
    expect(isDateTimeType('datetime')).toBe(true);
  });
  it('returns true for Nullable(DateTime) type', () => {
    expect(isDateTimeType('Nullable(DateTime)')).toBe(true);
  });
  it('returns true for DateTime64 type', () => {
    expect(isDateTimeType('DateTime64(3)')).toBe(true);
    expect(isDateTimeType('datetime64(3)')).toBe(true);
    expect(isDateTimeType("Datetime64(3, 'Asia/Istanbul')")).toBe(true);
  });
  it('returns true for Nullable(DateTime64(3)) type', () => {
    expect(isDateTimeType('Nullable(DateTime64(3))')).toBe(true);
    expect(isDateTimeType("Nullable(DateTime64(3, 'Asia/Istanbul'))")).toBe(true);
  });
  it('returns false for Date type', () => {
    expect(isDateTimeType('Date')).toBe(false);
    expect(isDateTimeType('date')).toBe(false);
    expect(isDateTimeType('Date32')).toBe(false);
    expect(isDateTimeType('date32')).toBe(false);
  });
  it('returns false for Nullable(Date) type', () => {
    expect(isDateTimeType('Nullable(Date)')).toBe(false);
    expect(isDateTimeType('Nullable(Date32)')).toBe(false);
    expect(isDateTimeType('nullable(date)')).toBe(false);
    expect(isDateTimeType('nullable(date32)')).toBe(false);
  });
  it('returns false for other types', () => {
    expect(isDateTimeType('boolean')).toBe(false);
    expect(isDateTimeType('String')).toBe(false);
  });
});

describe('isNumberType', () => {
  it('returns true for UInt* types', () => {
    expect(isNumberType('UInt8')).toBe(true);
    expect(isNumberType('UInt16')).toBe(true);
    expect(isNumberType('UInt32')).toBe(true);
    expect(isNumberType('UInt64')).toBe(true);
    expect(isNumberType('UInt128')).toBe(true);
    expect(isNumberType('UInt256')).toBe(true);
  });

  it('returns true for Int* types', () => {
    expect(isNumberType('Int8')).toBe(true);
    expect(isNumberType('Int16')).toBe(true);
    expect(isNumberType('Int32')).toBe(true);
    expect(isNumberType('Int64')).toBe(true);
    expect(isNumberType('Int128')).toBe(true);
    expect(isNumberType('Int256')).toBe(true);
  });

  it('returns true for Float types', () => {
    expect(isNumberType('Float32')).toBe(true);
    expect(isNumberType('Float64')).toBe(true);
  });

  it('returns true for Decimal types', () => {
    expect(isNumberType('Decimal(1,2)')).toBe(true);
    expect(isNumberType('Decimal32(3)')).toBe(true);
    expect(isNumberType('Decimal64(3)')).toBe(true);
    expect(isNumberType('Decimal128(3)')).toBe(true);
    expect(isNumberType('Decimal256(3)')).toBe(true);
  });

  it('returns false for other types', () => {
    expect(isNumberType('boolean')).toBe(false);
    expect(isNumberType('datetime')).toBe(false);
    expect(isNumberType('Nullable')).toBe(false);
  });
});

describe('isJsonType', () => {
  it('returns true for JSON type', () => {
    expect(isJsonType('JSON')).toBe(true);
    expect(isJsonType('json')).toBe(true);
  });

  it("returns true for legacy Object('json') type", () => {
    expect(isJsonType("Object('json')")).toBe(true);
    expect(isJsonType("object('json')")).toBe(true);
  });

  it('returns false for non-JSON types', () => {
    expect(isJsonType('String')).toBe(false);
    expect(isJsonType('Map(String, String)')).toBe(false);
    expect(isJsonType('UInt64')).toBe(false);
    expect(isJsonType('DateTime')).toBe(false);
  });
});

describe('getQueryOptionsFromSql', () => {
  testCondition('handles a table without a database', 'SELECT name FROM "foo"', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: '',
    table: 'foo',
    columns: [{ name: 'name', alias: undefined }],
    aggregates: [],
  });

  testCondition('handles a database with a special character', 'SELECT name FROM "foo-bar"."buzz"', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: 'foo-bar',
    table: 'buzz',
    columns: [{ name: 'name', alias: undefined }],
    aggregates: [],
  });

  testCondition('handles a database and a table', 'SELECT name FROM "db"."foo"', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: 'db',
    table: 'foo',
    columns: [{ name: 'name', alias: undefined }],
    aggregates: [],
  });

  testCondition('handles a database and a table with a dot', 'SELECT name FROM "db"."foo.bar"', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: 'db',
    table: 'foo.bar',
    columns: [{ name: 'name', alias: undefined }],
    aggregates: [],
  });

  testCondition('handles 2 columns', 'SELECT field1, field2 FROM "db"."foo"', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: 'db',
    table: 'foo',
    columns: [
      { name: 'field1', alias: undefined },
      { name: 'field2', alias: undefined },
    ],
    aggregates: [],
  });

  testCondition('handles a limit', 'SELECT field1, field2 FROM "db"."foo" LIMIT 20', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: 'db',
    table: 'foo',
    columns: [
      { name: 'field1', alias: undefined },
      { name: 'field2', alias: undefined },
    ],
    aggregates: [],
    limit: 20,
  });

  testCondition(
    'handles empty orderBy array',
    'SELECT field1, field2 FROM "db"."foo" LIMIT 20',
    {
      queryType: QueryType.Table,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [
        { name: 'field1', alias: undefined },
        { name: 'field2', alias: undefined },
      ],
      aggregates: [],
      orderBy: [],
      limit: 20,
    },
    false
  );

  testCondition('handles order by', 'SELECT field1, field2 FROM "db"."foo" ORDER BY field1 ASC LIMIT 20', {
    queryType: QueryType.Table,
    mode: BuilderMode.List,
    database: 'db',
    table: 'foo',
    columns: [
      { name: 'field1', alias: undefined },
      { name: 'field2', alias: undefined },
    ],
    aggregates: [],
    orderBy: [{ name: 'field1', dir: OrderByDirection.ASC }],
    limit: 20,
  });

  testCondition(
    'handles no select',
    'SELECT FROM "db"',
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: '',
      columns: [],
      aggregates: [],
    },
    false
  );

  testCondition(
    'does not escape * field',
    'SELECT * FROM "db"',
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: '',
      columns: [{ name: '*' }],
      aggregates: [],
      limit: undefined,
    },
    false
  );

  testCondition('handles aggregation function', 'SELECT sum(field1) FROM "db"."foo"', {
    queryType: QueryType.Table,
    mode: BuilderMode.Aggregate,
    database: 'db',
    table: 'foo',
    columns: [],
    aggregates: [{ column: 'field1', aggregateType: AggregateType.Sum, alias: undefined }],
    limit: undefined,
  });

  testCondition('handles aggregation with alias', 'SELECT sum(field1) as total_records FROM "db"."foo"', {
    queryType: QueryType.Table,
    mode: BuilderMode.Aggregate,
    database: 'db',
    table: 'foo',
    columns: [],
    aggregates: [{ column: 'field1', aggregateType: AggregateType.Sum, alias: 'total_records' }],
    limit: undefined,
  });

  testCondition(
    'handles 2 aggregations',
    'SELECT sum(field1) as total_records, count(field2) as total_records2 FROM "db"."foo"',
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      table: 'foo',
      database: 'db',
      columns: [],
      aggregates: [
        { column: 'field1', aggregateType: AggregateType.Sum, alias: 'total_records' },
        { column: 'field2', aggregateType: AggregateType.Count, alias: 'total_records2' },
      ],
      limit: undefined,
    }
  );

  testCondition(
    'handles aggregation with groupBy',
    'SELECT sum(field1) as total_records, count(field2) as total_records2 FROM "db"."foo" GROUP BY field3',
    {
      database: 'db',
      table: 'foo',
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      columns: [],
      aggregates: [
        { column: 'field1', aggregateType: AggregateType.Sum, alias: 'total_records' },
        { column: 'field2', aggregateType: AggregateType.Count, alias: 'total_records2' },
      ],
      groupBy: ['field3'],
    },
    false
  );

  testCondition(
    'handles aggregation with groupBy with columns having group by value',
    'SELECT field3, sum(field1) as total_records, count(field2) as total_records2 FROM "db"."foo" GROUP BY field3',
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      table: 'foo',
      database: 'db',
      columns: [{ name: 'field3' }],
      aggregates: [
        { column: 'field1', aggregateType: AggregateType.Sum, alias: 'total_records' },
        { column: 'field2', aggregateType: AggregateType.Count, alias: 'total_records2' },
      ],
      groupBy: ['field3'],
      limit: undefined,
    }
  );

  testCondition(
    'handles aggregation with group by and order by',
    'SELECT StageName, Type, count(Id) as count_of, sum(Amount) FROM "db"."foo" GROUP BY StageName, Type ORDER BY count_of DESC, StageName ASC',
    {
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      queryType: QueryType.Table,
      columns: [{ name: 'StageName' }, { name: 'Type' }],
      aggregates: [
        { column: 'Id', aggregateType: AggregateType.Count, alias: 'count_of' },
        { column: 'Amount', aggregateType: AggregateType.Sum, alias: undefined },
      ],
      groupBy: ['StageName', 'Type'],
      orderBy: [
        { name: 'count_of', dir: OrderByDirection.DESC },
        { name: 'StageName', dir: OrderByDirection.ASC },
      ],
    },
    false
  );

  testCondition(
    'handles aggregation with a IN filter',
    `SELECT count(id) FROM "db"."foo" WHERE ( stagename IN ('Deal Won', 'Deal Lost') )`,
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      columns: [],
      aggregates: [{ column: 'id', aggregateType: AggregateType.Count, alias: undefined }],
      filters: [
        {
          key: 'stagename',
          operator: FilterOperator.In,
          value: ['Deal Won', 'Deal Lost'],
          type: 'string',
        } as MultiFilter,
      ],
    }
  );

  testCondition(
    'handles aggregation with a single-value IN filter',
    `SELECT count(id) FROM "db"."foo" WHERE ( stagename IN ('Deal Won') )`,
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      columns: [],
      aggregates: [{ column: 'id', aggregateType: AggregateType.Count, alias: undefined }],
      filters: [
        {
          key: 'stagename',
          operator: FilterOperator.In,
          value: ['Deal Won'],
          type: 'string',
        } as MultiFilter,
      ],
      limit: undefined,
    }
  );

  testCondition(
    'handles aggregation with a NOT IN filter',
    `SELECT count(id) FROM "db"."foo" WHERE ( stagename NOT IN ('Deal Won', 'Deal Lost') )`,
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      columns: [],
      aggregates: [{ column: 'id', aggregateType: AggregateType.Count, alias: undefined }],
      filters: [
        {
          key: 'stagename',
          operator: FilterOperator.NotIn,
          value: ['Deal Won', 'Deal Lost'],
          type: 'string',
        } as MultiFilter,
      ],
      limit: undefined,
    }
  );

  testCondition(
    'handles aggregation with a single-value NOT IN filter',
    `SELECT count(id) FROM "db"."foo" WHERE ( stagename NOT IN ('Deal Lost') )`,
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      columns: [],
      aggregates: [{ column: 'id', aggregateType: AggregateType.Count, alias: undefined }],
      filters: [
        {
          key: 'stagename',
          operator: FilterOperator.NotIn,
          value: ['Deal Lost'],
          type: 'string',
        } as MultiFilter,
      ],
      limit: undefined,
    }
  );

  testCondition(
    'handles aggregation with datetime filter',
    `SELECT count(id) FROM "db"."foo" WHERE ( createddate >= $__fromTime AND createddate <= $__toTime )`,
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      columns: [],
      aggregates: [{ column: 'id', aggregateType: AggregateType.Count, alias: undefined }],
      filters: [
        {
          key: 'createddate',
          operator: FilterOperator.WithInGrafanaTimeRange,
          type: 'datetime',
        } as DateFilterWithoutValue,
      ],
      limit: undefined,
    }
  );

  testCondition(
    'handles aggregation with date filter',
    `SELECT count(id) FROM "db"."foo" WHERE ( NOT ( closedate >= $__fromTime AND closedate <= $__toTime ) )`,
    {
      queryType: QueryType.Table,
      mode: BuilderMode.Aggregate,
      database: 'db',
      table: 'foo',
      columns: [],
      aggregates: [{ column: 'id', aggregateType: AggregateType.Count, alias: undefined }],
      filters: [
        {
          key: 'closedate',
          operator: FilterOperator.OutsideGrafanaTimeRange,
          type: 'datetime',
        } as DateFilterWithoutValue,
      ],
      limit: undefined,
    }
  );

  testCondition(
    'handles timeseries function with "timeFieldType: DateType"',
    'SELECT $__timeInterval(time) as "time" FROM "db"."foo" GROUP BY time',
    {
      queryType: QueryType.TimeSeries,
      mode: BuilderMode.Trend,
      database: 'db',
      table: 'foo',
      columns: [{ name: 'time', type: 'datetime', hint: ColumnHint.Time }],
      aggregates: [],
      filters: [],
    },
    false
  );

  testCondition(
    'handles timeseries function with "timeFieldType: DateType" with a filter',
    'SELECT $__timeInterval(time) as "time" FROM "db"."foo" WHERE ( base IS NOT NULL ) GROUP BY time',
    {
      queryType: QueryType.TimeSeries,
      mode: BuilderMode.Trend,
      database: 'db',
      table: 'foo',
      columns: [{ name: 'time', type: 'datetime', hint: ColumnHint.Time }],
      aggregates: [],
      filters: [
        {
          condition: 'AND',
          filterType: 'custom',
          key: 'base',
          operator: FilterOperator.IsNotNull,
          type: 'LowCardinality(String)',
        },
      ],
    },
    false
  );

  testCondition(
    'handles parsing a column with a complex name with spaces and capital characters',
    'SELECT "Complex Name" FROM "db"."foo"',
    {
      queryType: QueryType.Table,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [{ name: 'Complex Name', alias: undefined }],
      aggregates: [],
    }
  );

  it('matches input query type', () => {
    const sql = 'SELECT test FROM "db"."foo"';
    const expectedOptions: QueryBuilderOptions = {
      queryType: QueryType.Logs,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [{ name: 'test', alias: undefined }],
      aggregates: [],
    };

    expect(getQueryOptionsFromSql(sql, QueryType.Logs)).toEqual(expectedOptions);
  });

  it('matches column hints with Grafana query aliases', () => {
    const sql = 'SELECT a as body, b as level FROM "db"."foo"';
    const expectedOptions: QueryBuilderOptions = {
      queryType: QueryType.Logs,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [
        { name: 'a', alias: 'body', hint: ColumnHint.LogMessage },
        { name: 'b', alias: 'level', hint: ColumnHint.LogLevel },
      ],
      aggregates: [],
      limit: undefined,
    };

    expect(getQueryOptionsFromSql(sql, QueryType.Logs)).toEqual(expectedOptions);
  });

  it('matches column hints with OTel log column names', () => {
    const mockDs = {} as Datasource;
    mockDs.getDefaultLogsColumns = jest.fn(() => otel.getLatestVersion().logColumnMap);

    const sql = 'SELECT "Timestamp", "SeverityText" FROM "db"."foo"';
    const expectedOptions: QueryBuilderOptions = {
      queryType: QueryType.Logs,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [
        { name: 'Timestamp', alias: undefined, hint: ColumnHint.Time },
        { name: 'SeverityText', alias: undefined, hint: ColumnHint.LogLevel },
      ],
      aggregates: [],
      limit: undefined,
    };

    expect(getQueryOptionsFromSql(sql, QueryType.Logs, mockDs)).toEqual(expectedOptions);
  });

  it('matches column hints with datasource log column names', () => {
    const mockDs = {} as Datasource;
    mockDs.getDefaultLogsColumns = jest.fn(
      () =>
        new Map([
          [ColumnHint.Time, 'SpecialTimestamp'],
          [ColumnHint.LogMessage, 'LogBody'],
        ])
    );

    const sql = 'SELECT "SpecialTimestamp", "LogBody" FROM "db"."foo"';
    const expectedOptions: QueryBuilderOptions = {
      queryType: QueryType.Logs,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [
        { name: 'SpecialTimestamp', alias: undefined, hint: ColumnHint.Time },
        { name: 'LogBody', alias: undefined, hint: ColumnHint.LogMessage },
      ],
      aggregates: [],
      limit: undefined,
    };

    expect(getQueryOptionsFromSql(sql, QueryType.Logs, mockDs)).toEqual(expectedOptions);
  });

  it('matches column hints with OTel trace column names', () => {
    const mockDs = {} as Datasource;
    mockDs.getDefaultTraceColumns = jest.fn(() => otel.getLatestVersion().traceColumnMap);

    const sql = 'SELECT "StartTime", "ServiceName" FROM "db"."foo"';
    const expectedOptions: QueryBuilderOptions = {
      queryType: QueryType.Traces,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [
        { name: 'StartTime', alias: undefined, hint: ColumnHint.Time },
        { name: 'ServiceName', alias: undefined, hint: ColumnHint.TraceServiceName },
      ],
      aggregates: [],
      limit: undefined,
    };

    expect(getQueryOptionsFromSql(sql, QueryType.Traces, mockDs)).toEqual(expectedOptions);
  });

  it('matches column hints with datasource trace column names', () => {
    const mockDs = {} as Datasource;
    mockDs.getDefaultTraceColumns = jest.fn(
      () =>
        new Map([
          [ColumnHint.Time, 'SpecialTimestamp'],
          [ColumnHint.TraceId, 'CustomTraceID'],
        ])
    );

    const sql = 'SELECT "SpecialTimestamp", "CustomTraceID" FROM "db"."foo"';
    const expectedOptions: QueryBuilderOptions = {
      queryType: QueryType.Traces,
      mode: BuilderMode.List,
      database: 'db',
      table: 'foo',
      columns: [
        { name: 'SpecialTimestamp', alias: undefined, hint: ColumnHint.Time },
        { name: 'CustomTraceID', alias: undefined, hint: ColumnHint.TraceId },
      ],
      aggregates: [],
      limit: undefined,
    };

    expect(getQueryOptionsFromSql(sql, QueryType.Traces, mockDs)).toEqual(expectedOptions);
  });

  it('Handles brackets and Grafana macros/variables', () => {
    const sql = `
      /* \${__variable} \${__variable.key} */
      SELECT
        *,
        \$__timeInterval(timestamp),
        '{"a": 1, "b": { "c": 2, "d": [1, 2, 3] }}'::json as bracketTest
      FROM default.table
      WHERE $__timeFilter(timestamp)
      AND col != \${variable}
      AND col != \${variable.key}
      AND col != \${variable.key:singlequote}
      AND col != '\${variable}'
      AND col != '\${__variable}'
      AND col != ('\${__variable.key}')
      AND col != \${variable:singlequote}
    `;

    const builderOptions = getQueryOptionsFromSql(sql);
    expect(builderOptions).not.toBeUndefined();
    expect(typeof builderOptions).not.toBe('string');
  });

  it('preserves a millisecond Logs range on a scalar column', () => {
    const sql =
      'SELECT Body as "body" FROM "db"."logs" WHERE ( Timestamp >= $__fromTime_ms AND Timestamp < $__toTime_ms + INTERVAL 1 MILLISECOND )';
    const options = getQueryOptionsFromSql(sql, QueryType.Logs);
    expect(options.filters).toEqual([
      { key: 'Timestamp', operator: FilterOperator.WithInGrafanaTimeRange, type: 'DateTime64(3)' },
    ]);
    expect(generateSql(options)).toBe(sql);
  });

  describe('letter case of names, which ClickHouse compares exactly', () => {
    it('keeps unquoted column names as written', () => {
      const options = getQueryOptionsFromSql(
        `SELECT Timestamp, ServiceName FROM "otel"."otel_logs" WHERE ServiceName = 'cart' ORDER BY Timestamp DESC LIMIT 10`
      );
      expect(options.columns?.map((c) => c.name)).toEqual(['Timestamp', 'ServiceName']);
      expect(options.filters?.map((f) => f.key)).toEqual(['ServiceName']);
      expect(options.orderBy).toEqual([{ name: 'Timestamp', dir: 'DESC' }]);
    });

    it('keeps aliases as written, quoted or not', () => {
      const options = getQueryOptionsFromSql(
        'SELECT Timestamp AS "timestamp", Body AS body, "TraceId" AS traceID FROM "otel"."otel_logs"'
      );
      expect(options.columns?.map((c) => [c.name, c.alias])).toEqual([
        ['Timestamp', 'timestamp'],
        ['Body', 'body'],
        ['TraceId', 'traceID'],
      ]);
    });

    it('keeps the names of aggregates and GROUP BY', () => {
      const options = getQueryOptionsFromSql(
        'SELECT ServiceName, count(*) AS Total FROM "otel"."otel_logs" GROUP BY ServiceName'
      );
      expect(options.aggregates).toEqual([{ aggregateType: 'count', column: '*', alias: 'Total' }]);
      expect(options.groupBy).toEqual(['ServiceName']);
    });

    it('builds the SQL it was read from again', () => {
      const sql = `SELECT Timestamp, ServiceName FROM "otel"."otel_logs" WHERE ( ServiceName = 'cart' ) ORDER BY Timestamp DESC LIMIT 10`;
      expect(generateSql(getQueryOptionsFromSql(sql))).toBe(sql);
    });

    it('keeps the names inside macro calls', () => {
      const filtered = getQueryOptionsFromSql('SELECT Body FROM "otel"."otel_logs" WHERE $__timeFilter(Timestamp)');
      expect(filtered.filters).toEqual([
        expect.objectContaining({ key: 'Timestamp', operator: FilterOperator.WithInGrafanaTimeRange }),
      ]);
      const bucketed = getQueryOptionsFromSql(
        'SELECT $__timeInterval(Timestamp) as "time", count(*) FROM "otel"."otel_logs" GROUP BY time',
        QueryType.TimeSeries
      );
      expect(bucketed.columns?.[0]).toEqual(expect.objectContaining({ name: 'Timestamp', alias: 'time' }));
    });
  });

  describe('IS NULL and IS NOT NULL', () => {
    it('gives the filter its column and a type', () => {
      const options = getQueryOptionsFromSql('SELECT Body FROM "otel"."otel_logs" WHERE SeverityText IS NOT NULL');
      expect(options.filters).toEqual([{ key: 'SeverityText', operator: FilterOperator.IsNotNull, type: 'string' }]);
    });

    it('starts a new filter after IS NULL', () => {
      const options = getQueryOptionsFromSql(
        `SELECT Body FROM "otel"."otel_logs" WHERE TraceId IS NULL AND ServiceName = 'cart'`
      );
      expect(options.filters?.map((f) => [f.key, f.operator, 'value' in f ? f.value : undefined])).toEqual([
        ['TraceId', FilterOperator.IsNull, undefined],
        ['ServiceName', FilterOperator.Equals, 'cart'],
      ]);
    });
  });

  describe('filter SQL round trips', () => {
    const prefix = 'SELECT a FROM "db"."t" WHERE ';
    const a = { key: 'a', operator: FilterOperator.Equals, type: 'string', value: 'x' };
    const b = { key: 'b', operator: FilterOperator.Equals, type: 'string', value: 'y' };
    const c = { key: 'c', operator: FilterOperator.Equals, type: 'string', value: 'z' };

    it.each([
      ["( a = 'x' ) OR ( b = 'y' ) AND ( c = 'z' )", [a, { ...b, condition: 'OR' }, { ...c, condition: 'AND' }]],
      [
        "( a = 'x' ) OR ( b = 'y' ) AND ( c NOT IN ('p', 'q') )",
        [a, { ...b, condition: 'OR' }, { ...c, condition: 'AND', operator: FilterOperator.NotIn, value: ['p', 'q'] }],
      ],
      [
        "( attrs['service.name'] = 'cart' )",
        [
          {
            key: 'attrs',
            mapKey: 'service.name',
            operator: FilterOperator.Equals,
            type: 'Map(String, String)',
            value: 'cart',
          },
        ],
      ],
      [
        "( a = 'x' ) AND ( NOT ( b LIKE '%y%' ) ) OR ( attrs['service.name'] IN ('cart') ) AND ( c IS NOT NULL )",
        [
          a,
          { ...b, condition: 'AND', operator: FilterOperator.NotLike },
          {
            condition: 'OR',
            key: 'attrs',
            mapKey: 'service.name',
            operator: FilterOperator.In,
            type: 'Map(String, String)',
            value: ['cart'],
          },
          { condition: 'AND', key: 'c', operator: FilterOperator.IsNotNull, type: 'string' },
        ],
      ],
      [
        "( Attrs['retries'] >= 2 ) OR ( NOT ( b ILIKE '%y%' ) )",
        [
          {
            key: 'Attrs',
            mapKey: 'retries',
            operator: FilterOperator.GreaterThanOrEqual,
            type: 'Map(String, Int64)',
            value: 2,
          },
          { ...b, condition: 'OR', operator: FilterOperator.NotILike },
        ],
      ],
    ])('preserves the filters and regenerates %s', (where, filters) => {
      const sql = prefix + where;
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters).toEqual(filters);
      expect(generateSql(options)).toBe(sql);
    });

    it('preserves grouping that follows SQL precedence', () => {
      const options = getQueryOptionsFromSql(prefix + "a = 'x' OR (b = 'y' AND c = 'z')", QueryType.Table);
      expect(generateSql(options)).toBe(prefix + "( a = 'x' ) OR ( b = 'y' ) AND ( c = 'z' )");
    });

    it('rejects grouping that a flat filter list would change', () => {
      expect(() => getQueryOptionsFromSql(prefix + "(a = 'x' OR b = 'y') AND c = 'z'", QueryType.Table)).toThrow(
        'The query builder cannot represent an OR group within an AND filter.'
      );
    });

    it('keeps NOT scoped to the first predicate', () => {
      const options = getQueryOptionsFromSql(prefix + "NOT (a = 'x') AND b ILIKE '%y%'", QueryType.Table);
      expect(options.filters).toEqual([
        { ...a, operator: FilterOperator.NotEquals },
        { ...b, condition: 'AND', operator: FilterOperator.ILike },
      ]);
      expect(generateSql(options)).toBe(prefix + "( a != 'x' ) AND ( b ILIKE '%y%' )");
    });

    it('rejects negated groups that the builder cannot represent', () => {
      expect(() => getQueryOptionsFromSql(prefix + "NOT (a = 'x' AND b = 'y')", QueryType.Table)).toThrow(
        'The query builder cannot represent this negated filter.'
      );
    });

    it('keeps a negated dashboard range scoped to its bounds', () => {
      const sql = prefix + "( NOT ( ts >= $__fromTime AND ts <= $__toTime ) ) OR ( b ILIKE '%y%' )";
      expect(generateSql(getQueryOptionsFromSql(sql, QueryType.Table))).toBe(sql);
    });

    it('preserves a fractional Map value', () => {
      const sql = prefix + "( attrs['ratio'] >= 1.5 )";
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters).toEqual([
        {
          key: 'attrs',
          mapKey: 'ratio',
          operator: FilterOperator.GreaterThanOrEqual,
          type: 'Map(String, Float64)',
          value: 1.5,
        },
      ]);
      expect(generateSql(options)).toBe(sql);
    });

    it.each([
      ["( attrs['when'] >= $__fromTime AND attrs['when'] <= $__toTime )", FilterOperator.WithInGrafanaTimeRange],
      [
        "( NOT ( attrs['when'] >= $__fromTime AND attrs['when'] <= $__toTime ) )",
        FilterOperator.OutsideGrafanaTimeRange,
      ],
    ])('preserves the dashboard time range %s', (where, operator) => {
      const sql = prefix + where;
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters).toEqual([{ key: 'attrs', mapKey: 'when', operator, type: 'Map(String, DateTime)' }]);
      expect(generateSql(options)).toBe(sql);
    });

    it('preserves the condition before ungrouped dashboard bounds', () => {
      const options = getQueryOptionsFromSql(
        prefix + "a = 'x' AND attrs['when'] >= $__fromTime AND attrs['when'] <= $__toTime",
        QueryType.Table
      );
      expect(generateSql(options)).toBe(
        prefix + "( a = 'x' ) AND ( attrs['when'] >= $__fromTime AND attrs['when'] <= $__toTime )"
      );
    });

    it.each([
      [FilterOperator.WithInGrafanaTimeRange, ''],
      [FilterOperator.OutsideGrafanaTimeRange, 'NOT'],
    ])('preserves a millisecond Logs range on a Map with %s', (operator, not) => {
      const bounds = "times['when'] >= $__fromTime_ms AND times['when'] < $__toTime_ms + INTERVAL 1 MILLISECOND";
      const sql = prefix + (not ? `( NOT ( ${bounds} ) )` : `( ${bounds} )`);
      const options = getQueryOptionsFromSql(sql, QueryType.Logs);
      expect(options.filters).toEqual([{ key: 'times', mapKey: 'when', operator, type: 'Map(String, DateTime64(3))' }]);
      expect(generateSql(options)).toBe(sql);
    });

    it.each([
      [FilterOperator.GreaterThanOrEqual, '$__fromTime', 'GRAFANA_START_TIME'],
      [FilterOperator.LessThan, '$__toTime', 'GRAFANA_END_TIME'],
      [FilterOperator.NotEquals, '$__toTime', 'GRAFANA_END_TIME'],
    ])('preserves a standalone dashboard value with %s %s', (operator, macro, value) => {
      const sql = prefix + `( a = 'x' ) OR ( times['when'] ${operator} ${macro} )`;
      const options = getQueryOptionsFromSql(sql, QueryType.Logs);
      expect(options.filters).toEqual([
        a,
        { condition: 'OR', key: 'times', mapKey: 'when', operator, type: 'Map(String, DateTime)', value },
      ]);
      expect(generateSql(options)).toBe(sql);
    });

    it('keeps standalone dashboard comparisons on different Map keys separate', () => {
      const sql = prefix + "( times['start'] >= $__fromTime ) AND ( times['end'] <= $__toTime )";
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters?.map((filter) => filter.operator)).toEqual([
        FilterOperator.GreaterThanOrEqual,
        FilterOperator.LessThanOrEqual,
      ]);
      expect(generateSql(options)).toBe(sql);
    });

    it('rejects millisecond dashboard bounds on different Map keys', () => {
      expect(() =>
        getQueryOptionsFromSql(
          prefix + "times['start'] >= $__fromTime_ms AND times['end'] < $__toTime_ms + INTERVAL 1 MILLISECOND",
          QueryType.Logs
        )
      ).toThrow('The query builder needs matching bounds to represent a dashboard time range.');
    });

    it.each(['settings', "team's SETTINGS"])('preserves a quoted Map key containing %s', (mapKey) => {
      const literal = mapKey.replace("'", "\\'");
      const sql = prefix + `( attrs['${literal}'] = 'cart' )`;
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters?.[0].mapKey).toBe(mapKey);
      expect(generateSql(options)).toBe(sql);
    });

    it('escapes an apostrophe in a decoded Map key and reads the generated SQL back', () => {
      const options = getQueryOptionsFromSql(prefix + "attrs['team''s'] = 'cart'", QueryType.Table);
      expect(options.filters?.[0].mapKey).toBe("team's");
      const generated = generateSql(options);
      expect(generated).toBe(prefix + String.raw`( attrs['team\'s'] = 'cart' )`);
      expect(getQueryOptionsFromSql(generated, QueryType.Table).filters).toEqual(options.filters);
    });

    it('reads a backslash in a generated Map key as one character', () => {
      const sql = prefix + "( attrs['paths\\\\app'] = 'cart' )";
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters?.[0].mapKey).toBe('paths\\app');
      expect(generateSql(options)).toBe(sql);
    });

    it('preserves UTF-8 escapes and rejects Map keys the builder cannot encode', () => {
      const options = getQueryOptionsFromSql(prefix + "attrs['caf\\xC3\\xA9'] = 'cart'", QueryType.Table);
      expect(generateSql(options)).toBe(prefix + "( attrs['café'] = 'cart' )");
      expect(() => getQueryOptionsFromSql(prefix + "attrs['\\xFF'] = 'cart'", QueryType.Table)).toThrow(
        'The query builder cannot represent a Map key with non-UTF-8 bytes.'
      );
    });

    it('restores multiple Grafana variables anywhere in a Map key', () => {
      const sql = prefix + "( attrs['service.${env}.${region}'] = 'cart' )";
      const options = getQueryOptionsFromSql(sql, QueryType.Table);
      expect(options.filters?.[0].mapKey).toBe('service.${env}.${region}');
      expect(generateSql(options)).toBe(sql);
    });
  });

  describe('a time series query taken to SQL and back', () => {
    const timeRange: DateFilterWithoutValue = {
      filterType: 'custom',
      condition: 'AND',
      key: '',
      hint: ColumnHint.Time,
      type: 'datetime',
      operator: FilterOperator.WithInGrafanaTimeRange,
    };
    const statusIsError: StringFilter = {
      filterType: 'custom',
      condition: 'AND',
      key: 'StatusCode',
      type: 'LowCardinality(String)',
      operator: FilterOperator.Equals,
      value: 'Error',
    };
    const trend = (options: Partial<QueryBuilderOptions>): QueryBuilderOptions => ({
      database: 'otel',
      table: 'otel_traces',
      queryType: QueryType.TimeSeries,
      mode: BuilderMode.Trend,
      columns: [{ name: 'Timestamp', type: 'DateTime64(9)', hint: ColumnHint.Time }],
      filters: [timeRange],
      ...options,
    });

    it.each<[string, QueryBuilderOptions]>([
      [
        'bucketed by milliseconds and grouped',
        trend({
          aggregates: [{ aggregateType: AggregateType.Count, column: '*' }],
          groupBy: ['ServiceName'],
          orderBy: [{ name: 'time', dir: OrderByDirection.ASC }],
          limit: 1000,
        }),
      ],
      [
        'bucketed by seconds, with two aggregates and no grouping',
        trend({
          columns: [{ name: 'TimestampTime', type: 'DateTime', hint: ColumnHint.Time }],
          aggregates: [
            { aggregateType: AggregateType.Average, column: 'Duration', alias: 'AvgDuration' },
            { aggregateType: AggregateType.Max, column: 'Duration' },
          ],
        }),
      ],
      [
        'grouped by two columns, with a filter',
        trend({
          aggregates: [{ aggregateType: AggregateType.Sum, column: 'Duration', alias: 'TotalDuration' }],
          groupBy: ['ServiceName', 'SpanKind'],
          filters: [timeRange, statusIsError],
          orderBy: [{ name: 'time', dir: OrderByDirection.ASC }],
          limit: 500,
        }),
      ],
      [
        'without aggregates',
        trend({
          mode: BuilderMode.Aggregate,
          columns: [{ name: 'Timestamp', type: 'DateTime64(9)', hint: ColumnHint.Time }, { name: 'Duration' }],
          limit: 100,
        }),
      ],
    ])('builds the query it was read from again: %s', (_name, builder) => {
      const sql = generateSql(builder);
      expect(generateSql(getQueryOptionsFromSql(sql, QueryType.TimeSeries))).toBe(sql);
    });

    it('reads a bucketed query back in trend mode, without grouping by the time column twice', () => {
      const options = getQueryOptionsFromSql(
        'SELECT $__timeInterval_ms(Timestamp) as "time", SeverityText, count(*) FROM "otel"."otel_logs" GROUP BY SeverityText, time ORDER BY time ASC',
        QueryType.TimeSeries
      );
      expect(options.mode).toBe(BuilderMode.Trend);
      expect(options.groupBy).toEqual(['SeverityText']);
      expect(options.columns?.[0]).toEqual(
        expect.objectContaining({ name: 'Timestamp', alias: 'time', type: 'DateTime64(3)', hint: ColumnHint.Time })
      );
    });
  });
});

function testCondition(name: string, sql: string, builder: QueryBuilderOptions, testQueryOptionsFromSql = true) {
  it(name, () => {
    expect(generateSql(builder)).toBe(sql);
    if (testQueryOptionsFromSql) {
      expect(getQueryOptionsFromSql(sql)).toEqual(builder);
    }
  });
}
