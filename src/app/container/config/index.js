import React from 'react';
import { SimpleTab, FormatMessage } from 'components';

import './style/index.less';
import EntityInit from './EntityInitFields';
import SystemParameter from './SystemParameter';
import FieldConfig from './FieldConfig';
import DictSQLTemplate from './DictSQLTemplate';
//import DbConnect from './DbConnect';
import {getPrefix} from '../../../lib/prefixUtil';

const Components = {
    EntityInit,
  SystemParameter,
    FieldConfig,
  DictSQLTemplate,
  //DbConnect,
};
export default React.memo(({prefix, dataSource, dataChange, updateDataSource,
                             config, getDataSource, active = '', tabs}) => {
  // H.1：画图/业务项目只显示系统参数页签（tabs 由宿主按项目类型给出），缺省显示全部
  const configTab = tabs || ['EntityInit', 'FieldConfig', 'SystemParameter', 'DictSQLTemplate']
  const currentPrefix = getPrefix(prefix);
  return <SimpleTab
      defaultActive={active.split('.')[0] || configTab[0]}
    options={configTab
      .map((d) => {
        const Com = Components[d] || '';
        return {
          key: d,
          title: FormatMessage.string({id: `config.${d}`}) || d,
          content: <Com active={active} config={config} getDataSource={getDataSource} updateDataSource={updateDataSource} dataSource={dataSource} prefix={currentPrefix} dataChange={dataChange}/>,
        };
      })}
  />;
});
