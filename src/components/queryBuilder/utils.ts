import {
  astVisitor,
  Expr,
  ExprCall,
  ExprInteger,
  ExprList,
  ExprNumeric,
  ExprRef,
  ExprString,
  FromTable,
  SelectedColumn,
} from 'pgsql-ast-parser';
import { isString } from 'lodash';
import {
  BooleanFilter,
  AggregateColumn,
  AggregateType,
  BuilderMode,
  DateFilter,
  DateFilterWithoutValue,
  Filter,
  FilterOperator,
  MultiFilter,
  NullFilter,
  NumberFilter,
  OrderBy,
  QueryBuilderOptions,
  ColumnHint,
  SelectedColumn as CHSelectedColumn,
  StringFilter,
  QueryType,
} from 'types/queryBuilder';
import { sqlToStatement } from 'data/ast';
import { getColumnByHint, getMapValueType, logColumnHintsToAlias } from 'data/sqlGenerator';
import { Datasource } from 'data/CHDatasource';
import { tryApplyColumnHints } from 'data/utils';

export const isBooleanType = (type: string): boolean => {
  return ['boolean'].includes(type?.toLowerCase());
};

export const isNumberType = (type: string): boolean => {
  return ['int', 'float', 'decimal'].some((t) => type?.toLowerCase().includes(t));
};

export const isDateType = (type: string): boolean => {
  const normalizedName = type?.toLowerCase();
  return normalizedName?.startsWith('date') || normalizedName?.startsWith('nullable(date');
};
export const isDateTimeType = (type: string): boolean => {
  const normalizedName = type?.toLowerCase();
  return normalizedName?.startsWith('datetime') || normalizedName?.startsWith('nullable(datetime');
};
export const isStringType = (type: string): boolean => {
  return !(isBooleanType(type) || isNumberType(type) || isDateType(type));
};
export const isJsonType = (type: string): boolean => {
  const t = type?.toLowerCase() || '';
  return t.startsWith('json') || t.startsWith("object('json')");
};
export const isNullFilter = (filter: Filter): filter is NullFilter => {
  return [FilterOperator.IsNull, FilterOperator.IsNotNull].includes(filter.operator);
};
export const isBooleanFilter = (filter: Filter): filter is BooleanFilter => {
  return isBooleanType(filter.type);
};
export const isNumberFilter = (filter: Filter): filter is NumberFilter => {
  return isNumberType(filter.type);
};
export const isDateFilterWithOutValue = (filter: Filter): filter is DateFilterWithoutValue => {
  return (
    isDateFilter(filter) &&
    [FilterOperator.WithInGrafanaTimeRange, FilterOperator.OutsideGrafanaTimeRange].includes(filter.operator)
  );
};
export const isDateFilter = (filter: Filter): filter is DateFilter => {
  return isDateType(getMapValueType(filter.type));
};
export const isStringFilter = (filter: Filter): filter is StringFilter => {
  return isStringType(filter.type) && ![FilterOperator.In, FilterOperator.NotIn].includes(filter.operator);
};
export const isMultiFilter = (filter: Filter): filter is MultiFilter => {
  return isStringType(filter.type) && [FilterOperator.In, FilterOperator.NotIn].includes(filter.operator);
};

export function getQueryOptionsFromSql(
  sql: string,
  queryType?: QueryType,
  datasource?: Datasource
): QueryBuilderOptions {
  const ast = sqlToStatement(sql);
  if (!ast) {
    throw new Error('The query is not valid SQL.');
  }
  if (ast.type !== 'select') {
    throw new Error('The query is not a select statement.');
  }
  if (!ast.from || ast.from.length !== 1) {
    throw new Error(`The query has too many 'FROM' clauses.`);
  }
  if (ast.from[0].type !== 'table') {
    throw new Error(`The 'FROM' clause is not a table.`);
  }
  const fromTable = ast.from[0] as FromTable;

  const columnsAndAggregates = getAggregatesFromAst(ast.columns || null);

  const builderOptions = {
    database: fromTable.name.schema || '',
    table: fromTable.name.name || '',
    queryType: queryType || QueryType.Table,
    mode: BuilderMode.List,
    columns: [],
    aggregates: [],
  } as QueryBuilderOptions;

  if (columnsAndAggregates.columns.length > 0) {
    builderOptions.columns = columnsAndAggregates.columns || [];
  }

  // Reconstruct column hints based off of known column names / aliases
  if (queryType === QueryType.Logs) {
    tryApplyColumnHints(builderOptions.columns!, datasource?.getDefaultLogsColumns()); // Try match default log columns
    tryApplyColumnHints(builderOptions.columns!, logColumnHintsToAlias); // Try match Grafana aliases
  } else if (queryType === QueryType.Traces) {
    tryApplyColumnHints(builderOptions.columns!, datasource?.getDefaultTraceColumns());
  }

  if (columnsAndAggregates.aggregates.length > 0) {
    builderOptions.mode = BuilderMode.Aggregate;
    builderOptions.aggregates = columnsAndAggregates.aggregates;
  }

  const timeColumn = getColumnByHint(builderOptions, ColumnHint.Time);
  if (timeColumn && (!queryType || queryType === QueryType.TimeSeries)) {
    builderOptions.queryType = QueryType.TimeSeries;
    if (builderOptions.aggregates?.length || 0) {
      builderOptions.mode = BuilderMode.Trend;
    }
  }

  if (ast.where) {
    builderOptions.filters = getFiltersFromAst(ast.where, timeColumn?.name || '');
  }

  const orderBy = ast.orderBy
    ?.map<OrderBy>((ob) => {
      if (ob.by.type !== 'ref') {
        return {} as OrderBy;
      }
      return { name: ob.by.name, dir: ob.order } as OrderBy;
    })
    .filter((x) => x.name);

  if (orderBy && orderBy.length > 0) {
    builderOptions.orderBy = orderBy!;
  }

  builderOptions.limit = ast.limit?.limit?.type === 'integer' ? ast.limit?.limit.value : undefined;

  // A trend query groups by its time column on its own, so the `GROUP BY ..., time` it generated is
  // read back without it; otherwise the next generation selects and groups by `time` twice.
  const trendTime = builderOptions.mode === BuilderMode.Trend ? timeColumn?.alias : undefined;
  const groupBy = ast.groupBy
    ?.map((gb) => {
      if (gb.type !== 'ref') {
        return '';
      }
      return gb.name;
    })
    .filter((x) => x !== '' && x !== trendTime);
  if (groupBy && groupBy.length > 0) {
    builderOptions.groupBy = groupBy;
  }

  return builderOptions;
}

function getFiltersFromAst(expr: Expr, timeField: string): Filter[] {
  const filters: Filter[] = [];
  let i = 0;
  const setCondition = (condition: 'AND' | 'OR') => {
    if (i > 0) {
      filters[i] = { ...filters[i], condition };
    }
  };
  const addRange = (range: NonNullable<ReturnType<typeof getDashboardRange>>, negated = false) => {
    filters[i] = {
      ...filters[i],
      ...range,
      operator: negated ? FilterOperator.OutsideGrafanaTimeRange : FilterOperator.WithInGrafanaTimeRange,
    } as Filter;
    i++;
  };
  const visitor = astVisitor((map) => ({
    expr: (e) => {
      switch (e?.type) {
        case 'binary':
          if (e.op === 'AND') {
            // The builder emits a flat list, so AND binds more tightly than OR.
            const operands: Expr[] = [];
            collectConjuncts(e, operands);
            for (let j = 0; j < operands.length; j++) {
              const operand = operands[j];
              if (operand.type === 'binary' && operand.op === 'OR') {
                throw new Error('The query builder cannot represent an OR group within an AND filter.');
              }
              if (j > 0) {
                setCondition('AND');
              }
              const range = getDashboardRange(operand, operands[j + 1]);
              if (range) {
                addRange(range);
                j++;
              } else {
                visitor.expr(operand);
              }
            }
          } else if (e.op === 'OR') {
            visitor.expr(e.left);
            setCondition('OR');
            visitor.expr(e.right);
          } else {
            if (e.right.type === 'ref' && dateComparisonOperators.has(e.op)) {
              const macro = e.right.name.toLowerCase();
              const value =
                macro === '$__fromtime' ? 'GRAFANA_START_TIME' : macro === '$__totime' ? 'GRAFANA_END_TIME' : undefined;
              const column = value && getDashboardFilterColumn(e.left);
              if (column) {
                filters[i] = {
                  ...filters[i],
                  key: column.ref.name,
                  mapKey: column.mapKey,
                  operator: e.op as FilterOperator,
                  type: 'datetime',
                  value,
                } as Filter;
                i++;
                break;
              }
            }
            if (Object.values(FilterOperator).includes(e.op as FilterOperator)) {
              filters[i] ??= {} as Filter;
              filters[i].operator = e.op as FilterOperator;
            }
            map.super().expr(e);
          }
          break;
        case 'ref':
          i = getRefFilter(e, filters, i);
          break;
        case 'arrayIndex':
          if (e.array.type === 'ref' && e.index.type === 'string' && e.index.value && filters[i] && !filters[i].key) {
            filters[i].mapKey = e.index.value;
            visitor.expr(e.array);
          } else {
            throw new Error('The query builder cannot represent this Map access.');
          }
          break;
        case 'string':
          i = getStringFilter(filters, i, e);
          break;
        case 'integer':
        case 'numeric':
          i = getNumericFilter(filters, i, e);
          break;
        case 'unary': {
          if (e.op !== 'NOT') {
            filters[i] ??= {} as Filter;
            filters[i].operator = e.op as FilterOperator;
            map.super().expr(e);
            break;
          }
          const { operand } = e;
          if (operand.type === 'binary') {
            if (operand.op === 'AND') {
              const range = getDashboardRange(operand.left, operand.right);
              if (range) {
                addRange(range, true);
                break;
              }
            }
            const operator = negatedOperators.get(operand.op);
            if (operator) {
              filters[i] ??= {} as Filter;
              filters[i].operator = operator;
              map.super().expr(operand);
              break;
            }
          }
          throw new Error('The query builder cannot represent this negated filter.');
        }
        case 'call':
          i = getCallFilter(e, timeField, filters, i);
          break;
        case 'list':
          i = getListFilter(filters, i, e);
          break;
        default:
          console.error(`${e?.type} is not supported. This is likely a bug.`);
          break;
      }
    },
  }));
  visitor.expr(expr);
  for (const filter of filters) {
    if (filter.mapKey) {
      // The SQL gives us the value's type, but the editor also needs to know this is a Map.
      const valueType = mapValueTypes[filter.type] ?? (isDateType(filter.type) ? filter.type : 'String');
      filter.type = `Map(String, ${valueType})`;
    }
  }
  return filters;
}

const negatedOperators = new Map<string, FilterOperator>([
  [FilterOperator.Equals, FilterOperator.NotEquals],
  [FilterOperator.Like, FilterOperator.NotLike],
  [FilterOperator.ILike, FilterOperator.NotILike],
]);

const mapValueTypes: Record<string, string> = { int: 'Int64', float: 'Float64', datetime: 'DateTime' };

const dateComparisonOperators = new Set<string>([
  FilterOperator.Equals,
  FilterOperator.NotEquals,
  FilterOperator.LessThan,
  FilterOperator.LessThanOrEqual,
  FilterOperator.GreaterThan,
  FilterOperator.GreaterThanOrEqual,
]);

function collectConjuncts(expr: Expr, operands: Expr[]) {
  if (expr.type === 'binary' && expr.op === 'AND') {
    collectConjuncts(expr.left, operands);
    collectConjuncts(expr.right, operands);
  } else {
    operands.push(expr);
  }
}

function getDashboardFilterColumn(expr: Expr): { ref: ExprRef; mapKey?: string } | undefined {
  if (expr.type === 'ref') {
    return { ref: expr };
  }
  if (expr.type === 'arrayIndex' && expr.array.type === 'ref' && expr.index.type === 'string' && expr.index.value) {
    return { ref: expr.array, mapKey: expr.index.value };
  }
  return undefined;
}

function getDashboardRange(lower: Expr, upper?: Expr): Pick<Filter, 'key' | 'mapKey' | 'type'> | undefined {
  if (
    lower.type !== 'binary' ||
    lower.op !== '>=' ||
    lower.right.type !== 'ref' ||
    upper?.type !== 'binary' ||
    upper.right.type !== 'ref'
  ) {
    return undefined;
  }
  const from = lower.right.name.toLowerCase();
  const to = upper.right.name.toLowerCase();
  const seconds = from === '$__fromtime' && to === '$__totime' && upper.op === '<=';
  const milliseconds = from === '$__fromtime_ms' && to === '$__totime_ms' && upper.op === '<';
  if (!seconds && !milliseconds) {
    return undefined;
  }
  const start = getDashboardFilterColumn(lower.left);
  const end = getDashboardFilterColumn(upper.left);
  if (
    !start ||
    !end ||
    start.ref.name !== end.ref.name ||
    start.ref.table?.name !== end.ref.table?.name ||
    start.ref.table?.schema !== end.ref.table?.schema ||
    start.mapKey !== end.mapKey
  ) {
    return undefined;
  }
  const type = milliseconds ? 'DateTime64(3)' : 'datetime';
  return start.mapKey ? { key: start.ref.name, mapKey: start.mapKey, type } : { key: start.ref.name, type };
}

function getRefFilter(e: ExprRef, filters: Filter[], i: number): number {
  if (/^\$__(?:from|to)time(?:_ms)?$/i.test(e.name)) {
    throw new Error('The query builder needs matching bounds to represent a dashboard time range.');
  }
  if (!filters[i].key) {
    filters[i].key = e.name;
    // IS NULL and IS NOT NULL take no value, so the filter is complete at its column. It still needs a
    // type, as the other converted filters have, because the filter editor reads it.
    if (isNullFilter(filters[i])) {
      filters[i].type = 'string';
      i++;
    }
    return i;
  }
  filters[i] = { ...filters[i], value: [e.name], type: 'string' } as Filter;
  i++;
  return i;
}

function getListFilter(filters: Filter[], i: number, e: ExprList): number {
  filters[i] = {
    ...filters[i],
    value: e.expressions.map((x) => {
      const k = x as ExprString;
      return k.value;
    }),
    type: 'string',
  } as Filter;
  i++;
  return i;
}

function getCallFilter(e: ExprCall, timeField: string, filters: Filter[], i: number): number {
  const val = `${e.function.name}(${e.args.map<string>((x) => (x as ExprRef).name).join(',')})`;
  //do not add the timeFilter that is used when using time series and remove the condition
  if (val === `$__timefilter(${timeField})`) {
    filters.splice(i, 1);
    return i;
  }
  if (val.startsWith('$__timefilter(')) {
    filters[i] = {
      ...filters[i],
      key: (e.args[0] as ExprRef).name,
      operator: FilterOperator.WithInGrafanaTimeRange,
      type: 'datetime',
    } as Filter;
    i++;
    return i;
  }
  filters[i] = { ...filters[i], value: val, type: 'datetime' } as Filter;
  if (!val) {
    i++;
  }
  return i;
}

function getStringFilter(filters: Filter[], i: number, e: ExprString): number {
  if (!filters[i].key) {
    filters[i] = { ...filters[i], key: e.value } as Filter;
    return i;
  }
  const { operator } = filters[i];
  const isLike = [FilterOperator.Like, FilterOperator.NotLike, FilterOperator.ILike, FilterOperator.NotILike].includes(
    operator
  );
  // The SQL generator adds one wildcard on each side of a LIKE filter's value.
  const text =
    isLike && e.value.length >= 2 && e.value.startsWith('%') && e.value.endsWith('%') ? e.value.slice(1, -1) : e.value;
  const value = [FilterOperator.In, FilterOperator.NotIn].includes(operator) ? [text] : text;
  filters[i] = { ...filters[i], value, type: 'string' } as Filter;
  i++;
  return i;
}

function getNumericFilter(filters: Filter[], i: number, e: ExprInteger | ExprNumeric): number {
  if (!filters[i].key) {
    filters[i] = { ...filters[i], key: e.value.toString() } as Filter;
    return i;
  }
  filters[i] = { ...filters[i], value: e.value, type: e.type === 'integer' ? 'int' : 'float' } as Filter;
  i++;
  return i;
}

function selectCallFunc(s: SelectedColumn): [AggregateColumn | string, string | undefined] {
  if (s.expr.type !== 'call') {
    return [{} as AggregateColumn, undefined];
  }
  let fields = s.expr.args.map((x) => {
    if (x.type !== 'ref') {
      return '';
    }
    return x.name;
  });
  if (fields.length > 1) {
    return ['', undefined];
  }
  if (Object.values(AggregateType).includes(s.expr.function.name.toLowerCase() as AggregateType)) {
    return [
      {
        aggregateType: s.expr.function.name as AggregateType,
        column: fields[0],
        alias: s.alias?.name,
      } as AggregateColumn,
      s.alias?.name,
    ];
  }
  return [fields[0], s.alias?.name];
}

function getAggregatesFromAst(selectClauses: SelectedColumn[] | null): {
  columns: CHSelectedColumn[];
  aggregates: AggregateColumn[];
} {
  if (!selectClauses) {
    return { columns: [], aggregates: [] };
  }

  const columns: CHSelectedColumn[] = [];
  const aggregates: AggregateColumn[] = [];

  for (let s of selectClauses) {
    switch (s.expr.type) {
      case 'ref':
        columns.push({ name: s.expr.name, alias: s.alias?.name });
        break;
      case 'call':
        const [columnOrAggregate, alias] = selectCallFunc(s);
        if (!columnOrAggregate) {
          break;
        }

        if (isString(columnOrAggregate)) {
          // $__timeInterval_ms buckets a DateTime64 column by milliseconds. Keeping the type makes the
          // builder generate it again instead of $__timeInterval, which floors to whole seconds.
          const type = s.expr.function.name.toLowerCase().endsWith('_ms') ? 'DateTime64(3)' : 'datetime';
          columns.push({ name: columnOrAggregate, type, alias, hint: ColumnHint.Time });
        } else {
          aggregates.push(columnOrAggregate);
        }
        break;
    }
  }

  return { columns, aggregates };
}

export const operMap = new Map<string, FilterOperator>([
  ['equals', FilterOperator.Equals],
  ['contains', FilterOperator.Like],
]);

export function getOper(v: string): FilterOperator {
  return operMap.get(v) || FilterOperator.Equals;
}
