// 不依赖其他文件[react相关/样式相关] 方便后续使用worker线程 此处方法皆为影子方法 所有方法都使用_开头
// 此文件中禁止引入dom/css/localStorage相关
import demoProject from './template/教学管理系统.pdma.json';
import allLangData from '../lang';
import _ from 'lodash';
import doT from 'dot';
import {separator} from '../../profile';
import {firstUp} from './string';
import './Math';
import {getCatalogCategories} from './model_catalog';
import {mergeConceptLogicalLinkCollections} from './concept_logical_links';
import {mergeProjectMetadataForImport} from './quality/projectMetadata';
import {mergeMetricPlatformForImport} from './metrics/persistence';

export const demoGroup = [{defKey: "DEFAULT_GROUP", defName: "默认分组"}];
export const demoTable = {
    entity: {
        "defKey": "SIMS_STUDENT",
        "defName": "学生",
        "comment": "",
        "env": {
            "base": {"nameSpace":"cn.chiner.domain","codeRoot":"SimsStudent"},
            "template":{
                "JAVA": {
                    "content":{
                        "suffix":"demo/entity/{{=it.codeRoot}}Entity.java"
                    }
                }
            },
            "custom":{"xpath":"xxx"}},
        "properties": {
            "partitioned by": "(pt_d string)",
            "row format delimited": "",
            "fields terminated by": "','",
            "collection items terminated by": "'-'"
        },
        "nameTemplate": "{defKey}[{defName}]",
        "fields": [
            {
                "defKey": "COLLEGE_ID",
                "defName": "所在学院ID",
                "comment": "",
                "len": 32,
                "scale": "",
                "primaryKey": false,
                "notNull": true,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "IdOrKey",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "CLASS_ID",
                "defName": "所在班级ID",
                "comment": "",
                "len": 32,
                "scale": "",
                "primaryKey": false,
                "notNull": true,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "IdOrKey",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "STUDENT_ID",
                "defName": "学生ID",
                "comment": "",
                "len": 32,
                "scale": "",
                "primaryKey": true,
                "notNull": true,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "IdOrKey",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "STUDENT_NAME",
                "defName": "学生姓名",
                "comment": "",
                "len": 90,
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Name",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "ENG_NAME",
                "defName": "英文名",
                "comment": "",
                "len": 90,
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Name",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "ID_CARD_NO",
                "defName": "身份证号",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "MOBILE_PHONE",
                "defName": "手机号",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "GENDER",
                "defName": "性别",
                "comment": "",
                "len": "32",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "'M'",
                "hideInGraph": false,
                "domain": "Dict",
                "refDict": "Gender",
                "refDictData": {
                    "defKey": "Gender",
                    "defName": "性别",
                    "intro": "",
                    "items": [
                        {
                            "defKey": "M",
                            "defName": "男",
                            "intro": "",
                            "parentKey": "",
                            "enabled": true,
                            "attr1": "",
                            "attr2": "",
                            "attr3": "",
                            "sort": "1"
                        },
                        {
                            "defKey": "F",
                            "defName": "女",
                            "intro": "",
                            "parentKey": "",
                            "enabled": true,
                            "attr1": "",
                            "attr2": "",
                            "attr3": "",
                            "sort": "2"
                        },
                        {
                            "defKey": "U",
                            "defName": "未知",
                            "intro": "",
                            "parentKey": "",
                            "enabled": true,
                            "attr1": "",
                            "attr2": "",
                            "attr3": "",
                            "sort": "3"
                        }
                    ]
                },
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "MONTHLY_SALARY",
                "defName": "月薪",
                "comment": "",
                "len": 24,
                "scale": 6,
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Money",
                "type": "Double",
                "dbType": "DECIMAL"
            },
            {
                "defKey": "BIRTH",
                "defName": "出生日期",
                "comment": "",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "DateTime",
                "type": "Date",
                "dbType": "DATETIME"
            },
            {
                "defKey": "AVATAR",
                "defName": "头像",
                "comment": "",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Int",
                "type": "Integer",
                "dbType": "INT"
            },
            {
                "defKey": "HEIGHT",
                "defName": "身高",
                "comment": "",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Int",
                "type": "Integer",
                "dbType": "INT"
            },
            {
                "defKey": "WEIGHT",
                "defName": "体重",
                "comment": "",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Int",
                "type": "Integer",
                "dbType": "INT"
            },
            {
                "defKey": "NATION",
                "defName": "名族",
                "comment": "",
                "len": "32",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "'01'",
                "hideInGraph": false,
                "domain": "Dict",
                "refDict": "GBNation",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "POLITICAL",
                "defName": "政治面貌",
                "comment": "",
                "len": "32",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": false,
                "domain": "Dict",
                "refDict": "Political",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "MARITAL",
                "defName": "婚姻状况",
                "comment": "",
                "len": "32",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "'UNMARRIED'",
                "hideInGraph": true,
                "domain": "Dict",
                "refDict": "Marital",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "DOMICILE_PLACE_PROVINCE",
                "defName": "籍贯（省）",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "DOMICILE_PLACE_CITY",
                "defName": "籍贯（市）",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "DOMICILE_PLACE_ADDRESS",
                "defName": "户籍地址",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "HOBBY",
                "defName": "爱好",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "INTRO",
                "defName": "简要介绍",
                "comment": "",
                "len": "900",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DescText",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "PRESENT_ADDRESS",
                "defName": "居住地址",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "EMAIL",
                "defName": "电子邮件",
                "comment": "",
                "len": "60",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DefaultString",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "ENTRY_DATE",
                "defName": "入学日期",
                "comment": "",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "DateTime",
                "type": "Date",
                "dbType": "DATETIME"
            },
            {
                "defKey": "STATUS",
                "defName": "状态",
                "comment": "",
                "len": "32",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "'Normal'",
                "hideInGraph": true,
                "domain": "Dict",
                "refDict": "StudentStatus",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "TENANT_ID",
                "defName": "租户号",
                "comment": "",
                "len": 32,
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "domain": "IdOrKey",
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "REVISION",
                "defName": "乐观锁",
                "comment": "",
                "domain": "Int",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "CREATED_BY",
                "defName": "创建人",
                "comment": "",
                "domain": "IdOrKey",
                "len": 32,
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "CREATED_TIME",
                "defName": "创建时间",
                "comment": "",
                "domain": "DateTime",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "type": "Integer",
                "dbType": "INT"
            },
            {
                "defKey": "UPDATED_BY",
                "defName": "更新人",
                "comment": "",
                "domain": "IdOrKey",
                "len": 32,
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "type": "String",
                "dbType": "VARCHAR"
            },
            {
                "defKey": "UPDATED_TIME",
                "defName": "更新时间",
                "comment": "",
                "domain": "DateTime",
                "len": "",
                "scale": "",
                "primaryKey": false,
                "notNull": false,
                "autoIncrement": false,
                "defaultValue": "",
                "hideInGraph": true,
                "type": "Date",
                "dbType": "DATETIME"
            }
        ],
        "correlations": [
            {
                "myField": "CLASS_ID",
                "refEntity": "SIMS_CLASS",
                "refField": "CLASS_ID",
                "myRows": "n",
                "refRows": "1",
                "innerType": ""
            }
        ],
        "indexes": [
            {
                "defKey": "idx_smis_student_01",
                "defName": null,
                "unique": false,
                "comment": "",
                "fields": [
                    {
                        "fieldDefKey": "STUDENT_NAME",
                        "ascOrDesc": "A"
                    },
                    {
                        "fieldDefKey": "ENG_NAME",
                        "ascOrDesc": "A"
                    }
                ]
            },
            {
                "defKey": "idx_smis_student_cert",
                "defName": null,
                "unique": false,
                "comment": "",
                "fields": [
                    {
                        "fieldDefKey": "ID_CARD_NO",
                        "ascOrDesc": "A"
                    }
                ]
            }
        ],
        "refEntities": ["SIMS_STUDENT"],
    },
    group: demoGroup,
};
export const _getDefaultTemplate = (db, template, dataSource, lang = 'zh') => {
    const dataType = dataSource.profile?.dataTypeSupports?.filter(d => d.id === db)[0];
    if (dataType) {
        const emptyDataType = demoProject.profile.dataTypeSupports.filter(d => d.defKey?.toLocaleLowerCase()
            === dataType.defKey?.toLocaleLowerCase())[0];
        const emptyTemplate = demoProject.profile.codeTemplates.filter(c => c.applyFor === emptyDataType?.id)[0];
        return emptyTemplate?.[template] || `# ${allLangData[lang].emptyDefaultTemplate}`;
    }
    return `# ${allLangData[lang].emptyDefaultTemplate}`;
};

export const _transform = (f, dataSource, code, type = 'id', codeType = 'dbDDL', omitName = []) => {
    // 获取该数据表需要显示的字段
    const domains = dataSource?.domains || [];
    const entities = dataSource?.entities || [];
    const mappings = dataSource?.dataTypeMapping?.mappings || [];
    const db = _.get(dataSource, 'profile.default.db', _.get(dataSource, 'profile.dataTypeSupports[0].id'));
    const dicts = dataSource?.dicts || [];
    const uiHints = _.get(dataSource, 'profile.uiHint', []);
    const temp = {};
    if(f.baseType) {
        const mapping = mappings.find(m => m.id === f.baseType);
        temp.baseType = mapping?.defName || mapping?.defKey || '';
        temp.type = mapping?.[code || db] || f.type || '';
        temp.dbType = mapping?.[db] || f.type || '';
        temp.baseTypeData = mapping;
    } else {
        temp.dbType = f.type || '';
    }
    if (f.domain) {
        // 转换数据域
        const domain = domains.find(dom => dom[type] === f.domain) || { len: '', scale: '' };
        temp.len = domain.len === undefined ? '' : domain.len;
        temp.scale = domain.scale === undefined ? '' : domain.scale;
        temp.domain = type === 'id' ? (domain.defName || domain.defKey) : f.domain;
        temp.domainData = domain;
    }
    // 转换数据字典
    if (f.refDict && !omitName.includes('refDict')) {
        const dictIndex = dicts.findIndex(d => d[type] === f.refDict);
        const dict = dicts[dictIndex];
        temp.refDict = dict?.defName || dict?.defKey;
        temp.refDictData = dict || {};
    }
    // 转换UI建议
    if (f.uiHint) {
        const uiHintIndex = uiHints.findIndex(u => u[type] === f.uiHint);
        if(uiHintIndex > -1) {
            const uiHint = uiHints[uiHintIndex];
            temp.uiHint = uiHint?.defName || uiHint?.defKey;
            temp.uiHintData = uiHint;
        }
    }
    // 转换引用数据表  如果是视图
    if (entities && f.refEntity) {
        const entity = entities.find(e => e[type] === f.refEntity);
        if (entity) {
            const field = (entity.fields || []).find(fie => f.refEntityField === fie[type]);
            temp.refEntity = entity.defKey || '';
            if(field) {
                temp.refEntityField = field?.defKey || '';
            } else {
                temp.refEntityField = '';
            }
        }
    }
    return temp;
};


export const _camel = (str, firstUpper) => {
    let ret = str.toLowerCase();
    ret = ret.replace( /_([\w+])/g, function( all, letter ) {
        return letter.toUpperCase();
    });
    if(firstUpper){
        ret = ret.replace(/\b(\w)(\w*)/g, function($0, $1, $2) {
            return $1.toUpperCase() + $2;
        });
    }
    return ret;
};

export const _getDefaultEnv = (e) => {
    return {
        ...(e.env || {}),
        base: {
            ...(e.env?.base || {}),
            nameSpace: e.env?.base?.nameSpace || '',
            codeRoot: e.env?.base?.codeRoot || _camel(e.defKey, true),
        }
    }
}

export const _getMessage = ({lang = 'zh', id, defaultMessage, format, data}) => {
    const reg = /\{(\w+)\}/g; // 国际化变量替换 格式为 {变量名} data中的变量名与之匹配
    const langData = allLangData[lang];
    const message = _.get(langData, id, defaultMessage);
    const defaultFormat = () => {
        if (data) {
            return message.replace(reg, (...replaces) => {
                return data[replaces[1]];
            });
        }
        return message;
    };
    return format ? format(message) : defaultFormat();
};

export const _getEmptyMessage = (name, dataSource, code) => {
    // 数据库[MySQL]的版本模板[增加字段]没有维护
    const support = _.get(dataSource, 'profile.dataTypeSupports', []).filter(s => s.id === code)[0];
    return `# ${_getMessage({
        id: 'versionData.templateEmpty',
        data: {
            name: support?.defKey || code,
            type: _getMessage({id: `tableTemplate.${name}`})
        }
    })}`;
};
export const _getTemplateString = (template, templateData, isDemo, dataSource , code) => {
    const underline = (str, upper) => {
        const ret = str?.replace(/([A-Z])/g,"_$1") || '';
        if(upper){
            return ret.toUpperCase();
        }else{
            return ret.toLowerCase();
        }
    };
    const upperCase = (str) => {
        return str?.toLocaleUpperCase() || '';
    };
    const lowerCase = (str) => {
        return str?.toLocaleLowerCase() || '';
    };
    const join = (...args) => {
        if(args.length<=2)return args[0];
        const datas = [];
        const delimter = args[args.length-1];
        for(let i=0;i<args.length-1;i++){
            if(/^\s*$/.test(args[i]))continue;
            datas.push(args[i]);
        }
        return datas.join(delimter);
    };
    const objectkit = {
        isJSON: function(obj) {
            var isjson = typeof(obj) == "object" && Object.prototype.toString.call(obj).toLowerCase() == "[object object]" && !obj.length;
            return isjson;
        },
        deepClone: function(obj) {
            return JSON.parse(JSON.stringify(obj));
        },
        equals: function(v1, v2) {
            if (typeof(v1) === "object" && objectkit.isJSON(v1) && typeof(v2) === "object" && objectkit.isJSON(v2)) {
                return JSON.stringify(v1) == JSON.stringify(v2);
            } else {
                return v1 == v2;
            }

        }
    };
    const getIndex = (array, arg, n) => {
        var i = isNaN(n) || n < 0 ? 0 : n;
        for (; i < array.length; i++) {
            if (array[i] == arg) {
                return i;
            } else if (typeof(array[i]) === "object" && objectkit.equals(array[i], arg)) {
                return i;
            }
        }
        return -1;
    };
    const contains = (array, obj) => {
        return getIndex(array, obj) >= 0;
    };
    const uniquelize = (array) => {
        var copy = clone(array);
        const temp = [];
        for (var i = 0; i < copy.length; i++) {
            if (!contains(temp, copy[i])) {
                temp.push(copy[i]);
            }
        }
        return temp;
    };
    const clone = (array) => {
        var cloneList = Array();
        for (var i = 0, a = 0; i < array.length; i++) {
            cloneList.push(array[i]);
        }
        return cloneList;
    };
    const each = (array, fn) => {
        fn = fn || Function.K;
        var a = [];
        var args = Array.prototype.slice.call(arguments, 1);
        for (var i = 0; i < array.length; i++) {
            var res = fn.apply(array, [array[i], i].concat(args));
            if (res != null) a.push(res);
        }
        return a;
    };
    const intersect = (array1, array2) => {
        // 交集
        const copy = clone(array1);
        const r = each(uniquelize(copy), function(o) { return contains(array2, o) ? o : null });
        return [].concat(r);
    };
    const union = (array1, array2) => {
        var copy = clone(array1);
        var r = uniquelize(copy.concat(array2));
        return [].concat(r);
    };
    const minus = (array1, array2) => {
        var copy = clone(array1);
        var r = each(uniquelize(copy), function(o) { return contains(array2, o) ? null : o });
        return [].concat(r);
    };
    const tplText = template.replace(/(^\s*)|(\s*$)/g, "");
    const getCode = () => {
        return code || _.get(dataSource, 'profile.default.db', dataSource.profile?.dataTypeSupports[0]?.id);
    }
    const getTemplate = () => {
        const allTemplate = _.get(dataSource, 'profile.codeTemplates', []);
        return allTemplate.filter(t => t.applyFor === getCode())[0] || {};
    };
    const currentEntityIndexRebuildDDL = (baseInfo, newIndexes = [], fields = [], type = 'entity') => {
        const codeTemplate = getTemplate();
        const data = isDemo ? demoTable.entity : {...baseInfo, fields, indexes: newIndexes};
        return `${_getTemplateString(codeTemplate.deleteIndex || _getEmptyMessage('deleteIndex', dataSource, getCode()), {
            [type]: {
                ...data,
                env: _getDefaultEnv(data),
            },
            separator: templateData.sqlSeparator,
        })}${_getTemplateString(codeTemplate.createIndex || _getEmptyMessage('createIndex', dataSource, getCode()), {
            [type]: {
                ...data,
                env: _getDefaultEnv(data),
            },
            separator: templateData.sqlSeparator,
        })}`
    }
    const currentEntityDropDDL = (data, type = 'entity') => {
        const codeTemplate = getTemplate();
        return _getTemplateString(codeTemplate.deleteTable || _getEmptyMessage('deleteTable', dataSource, getCode()), {
            [type]: { defKey: isDemo ? demoTable.entity.defKey : data.defKey },
            type,
            separator: templateData.sqlSeparator,
        });
    };
    const currentEntityCreateDDL = (data, type = 'entity') => {
        const codeTemplate = getTemplate();
        const name = type === 'entity' ? 'createTable' : 'createView';
        return _getTemplateString(codeTemplate[name] || _getEmptyMessage(name, dataSource, getCode()), {
            [type]: isDemo ? demoTable.entity : {
                ...data,
                env: _getDefaultEnv(data),
            },
            separator: templateData.sqlSeparator,
        });
    }
    const conf = {
        evaluate:    /\{\{([\s\S]+?)\}\}/g,
        interpolate: /\{\{=([\s\S]+?)\}\}/g,
        encode:      /\{\{!([\s\S]+?)\}\}/g,
        use:         /\{\{#([\s\S]+?)\}\}/g,
        define:      /\{\{##\s*([\w\.$]+)\s*(\:|=)([\s\S]+?)#\}\}/g,
        conditional: /\{\{\?(\?)?\s*([\s\S]*?)\s*\}\}/g,
        iterate:     /\{\{~\s*(?:\}\}|([\s\S]+?)\s*\:\s*([\w$]+)\s*(?:\:\s*([\w$]+))?\s*\}\})/g,
        varname: 'it',
        strip: false,
        append: true,
        doNotSkipEncoded:false,
        selfcontained: false
    };
    let resultText = doT.template(tplText, conf)({
        ...templateData,
        func: {
            camel: _camel,
            underline: underline,
            upperCase: upperCase,
            lowerCase: lowerCase,
            join: join,
            intersect: intersect,
            union: union,
            minus: minus,
            indexRebuildDDL: currentEntityIndexRebuildDDL,
            dropDDL: currentEntityDropDDL,
            createDDL: currentEntityCreateDDL,
        }
    });
    resultText = resultText.replace(/\n(\n)*( )*(\n)*\n/g,"\n");  //删除空行
    resultText = resultText.replace(/\r\n(\r\n)*( )*(\r\n)*\r\n/g,"\r\n"); //(不同操作系统换行符有区别)删除空行
    resultText = resultText.replace(/\$blankline/g,'');              //单独处理需要空行的情况
    return resultText;
};

export const _getDataByChanges = (changes, dataSource, lang = 'zh') => {
    try {
        const code = _.get(dataSource, 'profile.default.db', dataSource.profile?.dataTypeSupports[0]?.id);
        const allTemplate = _.get(dataSource, 'profile.codeTemplates', []);
        const codeTemplate = allTemplate.filter(t => t.applyFor === code)[0] || {};
        const sqlSeparator = _.get(dataSource, 'profile.sql.delimiter', ';');
        let sqlString = _getTemplateString(codeTemplate.update || _getDefaultTemplate(code, 'update', dataSource, lang), {
            changes,
            separator: sqlSeparator,
        }, false, dataSource, code);
        // const DDLToggleCase = dataSource?.profile?.DDLToggleCase || '';
        // if (DDLToggleCase) {
        //   return DDLToggleCase === 'U' ? sqlString.toLocaleUpperCase() : sqlString.toLocaleLowerCase();
        // }
        return sqlString;
    } catch (e) {
        console.log(e);
        return JSON.stringify(e.message, null, 2);
    }
};

export const _mergeData = (pre, next, needOld, merge = true, mergeNames) => {
    // 如果defKey相同，那么数据唯一标识将沿用，其余将使用后者覆盖
    if(Array.isArray(pre)) {
        return next.reduce((a, b, i) => {
            const temp = [...a];
            const index = pre.findIndex(p => (p.defKey === b.defKey) || (p.id === b.id));
            if (!b.defKey) {
                temp[i] = _mergeData(temp[i], b, needOld, merge);
            } else if (index < 0) {
                return temp.concat(b);
            } else {
                temp[index] = _mergeData(temp[index], b, needOld, merge);
            }
            return temp;
        }, pre);
    } else if (typeof pre === 'object' && pre !== null) {
        const otherData = {};
        if (pre.id) {
            otherData.id = pre.id;
            if (needOld) {
                otherData.old = next.id;
            }
        }
        const tempKeys = [...new Set(Object.keys(next).concat(Object.keys(pre)))];
        const allKeys = mergeNames? mergeNames(pre, next, tempKeys) : tempKeys;
        return {
            ...pre,
            ...allKeys.reduce((a, b) => {
                return {
                    ...a,
                    [b]: pre[b] === undefined ? next[b] :
                        (next[b] === undefined ? pre[b] : _mergeData(pre[b], next[b], false, merge)),
                };
            }, {}),
            ...otherData,
        };
    }
    //console.log(merge ? next : pre);
    return merge ? next : pre;
};

export const _getFieldBaseType = (f, domains, mappings, currentDb) => {
    const type2baseTye = (type) => {
        return mappings.find(m => m[currentDb]?.toLocaleLowerCase()
            === type?.toLocaleLowerCase())?.id || ''
    }
    // 计算字段的baseType并存储
    if(!f.baseType) {
        if(f.domain) {
            const domainData = domains.find(d => d.id === f.domain);
            return domainData?.applyFor || type2baseTye(f.type);
        }
        return type2baseTye(f.type);
    }
    return f.baseType;
}

// Catalog references follow the object ID replacements used by import/merge.
export const _remapModelCatalog = (catalog, collections, type = 'old') => {
    if (!catalog) return catalog;
    const remap = (kind, id) => (collections[kind] || []).find(item => item[type] === id)?.id || id;
    // S1 整改 F3：物理库 categoryId 先按 category 映射，未命中回退 legacyGroup
    // （旧主题域）：categoryId=OLD_GROUP 且只有 legacyGroup old→NEW_GROUP 映射时
    // 必须得到 NEW_GROUP，不能原样保留旧域 id
    const remapDbCategory = (id) => {
        const mapped = remap('category', id);
        return mapped !== id ? mapped : remap('legacyGroup', id);
    };
    return {...catalog,
        layers: (catalog.layers || []).map(layer => ({...layer, id: remap('layer', layer.id)})),
        categories: (catalog.categories || []).map(category => ({...category,
            id: remap('category', category.id),
            layerId: remap('layer', category.layerId),
            ...(category.legacyGroupId ? {legacyGroupId: remap('legacyGroup', category.legacyGroupId)} : {}),
            members: Object.keys(category.members || {}).reduce((members, kind) => ({...members,
                [kind]: [...new Set((category.members[kind] || []).map(id => remap(kind, id)))],
            }), {}),
        })),
        // S1 R6：物理模型库容器随项目重构同步重映射（缺映射保留原值，回收兜底）
        ...(catalog.physicalDatabases ? {physicalDatabases: catalog.physicalDatabases.map(db => ({
            ...db,
            id: remap('database', db.id),
            categoryId: remapDbCategory(db.categoryId),
            dbTypeId: remap('dataTypeSupport', db.dbTypeId),
        }))} : {}),
    };
};

const mergeModelCatalog = (oldCatalog, newCatalog, collections, typeOldNew, importedCollections) => {
    if (!oldCatalog && !newCatalog) return undefined;
    const layers = (oldCatalog?.layers || []).slice();
    const layerMap = (newCatalog?.layers || []).map(layer => {
        const match = layers.find(item => item.id === layer.id || (layer.defKey && item.defKey === layer.defKey));
        if (!match) layers.push(layer);
        return {...layer, old: layer.id, id: match?.id || layer.id};
    });
    const mapped = _remapModelCatalog(newCatalog, {...collections, layer: layerMap});
    const categories = (oldCatalog?.categories || []).slice();
    // 分类匹配同时记录导入→目标 id 映射，供物理模型库 categoryId 对齐
    const categoryMap = [];
    (mapped?.categories || []).forEach(category => {
        const index = categories.findIndex(item => item.id === category.id
            || (category.legacyGroupId && item.legacyGroupId === category.legacyGroupId)
            || (category.defKey && item.defKey === category.defKey
                && item.layerId === category.layerId && item.kind === category.kind
                && !item.legacyGroupId && !category.legacyGroupId));
        if (index < 0) {
            categories.push(category);
            categoryMap.push({old: category.id, id: category.id});
        } else {
            const current = categories[index];
            const members = {...current.members};
            Object.keys(category.members || {}).forEach(kind => {
                members[kind] = [...new Set((members[kind] || []).concat(category.members[kind] || []))];
            });
            categories[index] = {...current, members};
            categoryMap.push({old: category.id, id: current.id});
        }
    });
    // S1 R6：合并物理模型库。同一库判定 = 重映射后分类 + defKey(忽略大小写) + 重映射后类型，
    // 三者全同才并入目标库；同号不同库保留双方（导入方换新 id），绝不覆盖目标原库。
    const remapType = (id) => (typeOldNew || []).filter(t => t.old === id)[0]?.id;
    const remapCategory = (id) => {
        if (id == null) return null;
        const direct = categoryMap.filter(m => m.old === id)[0]?.id;
        if (direct) return direct;
        // S1 整改 F3：category 映射未命中时回退 legacyGroup（viewGroups）old→new，
        // 再按合并后分类的 legacyGroupId 对齐目标挂载分类；仍无则保留映射后的
        // 主题域 id 本身（未挂载主题域按 group id 投影为分类，同样有效）
        const legacyId = (collections.legacyGroup || []).filter(t => t.old === id)[0]?.id;
        if (legacyId) {
            return categoryMap.filter(m => m.old === legacyId)[0]?.id
                || categories.filter(c => c.legacyGroupId === legacyId)[0]?.id
                || legacyId;
        }
        return id;
    };
    const databases = (oldCatalog?.physicalDatabases || []).slice();
    const databaseMap = (newCatalog?.physicalDatabases || []).map((db) => {
        const categoryId = remapCategory(db.categoryId);
        const dbTypeId = remapType(db.dbTypeId) || db.dbTypeId;
        const defKey = String(db.defKey || '').toLowerCase();
        const match = databases.find(item => String(item.defKey || '').toLowerCase() === defKey
            && (item.categoryId == null ? null : item.categoryId)
                === (categoryId == null ? null : categoryId)
            && item.dbTypeId === dbTypeId);
        let id = db.id;
        if (match) {
            id = match.id;
        } else if (databases.some(item => item.id === db.id)) {
            id = Math.uuid();
        }
        if (!match) {
            databases.push({...db, categoryId, dbTypeId, id});
        }
        return {old: db.id, id};
    });
    const catalog = {...oldCatalog, version: 1, layers, categories};
    // 双方均无该元数据时不新增空数组
    if (databases.length > 0 || oldCatalog?.physicalDatabases) {
        catalog.physicalDatabases = databases;
    }
    // S3-LINKS：概念-逻辑关联随导入合并——导入边端点经 concept/logic 集合映射重建
    // （并入项 old=导入id / 追加项同 id 两种命中，来源不在导入侧一律 unresolved，
    // 禁止目标项目同号误绑），换新边 ID 后按端点对去重，目标已有同端点对边时保留目标边
    const targetLinks = oldCatalog?.conceptLogicalLinks || [];
    const importedLinks = newCatalog?.conceptLogicalLinks || [];
    if (targetLinks.length > 0 || importedLinks.length > 0) {
        catalog.conceptLogicalLinks = mergeConceptLogicalLinkCollections(
            targetLinks, importedLinks, {
                concepts: collections.conceptEntity || [],
                logics: collections.logicEntity || [],
                importedConcepts: importedCollections?.conceptEntities || [],
                importedLogics: importedCollections?.logicEntities || [],
            });
    }
    return {catalog, databaseMap};
};

export const _mergeDataSource = (oldDataSource, newDataSource, selectEntity, ignoreProps) => {
    // 合并项目
    // 合并数据类型/代码模板/数据类型匹配
    // 计算新增和更新的数据
    const dataTypeSupports = oldDataSource.profile?.dataTypeSupports || [];
    const newDataTypeSupports = (newDataSource.profile?.dataTypeSupports || []);
    const tempDataTypeSupports = _mergeData(dataTypeSupports, newDataTypeSupports, true, false);
    // 合并代码模板
    const codeTemplates =  oldDataSource.profile?.codeTemplates || [];
    const newCodeTemplates = (newDataSource.profile?.codeTemplates || []);
    const tempCodeTemplates = _mergeData(
        codeTemplates.map(c => ({...c, defKey: c.applyFor, id: c.applyFor})),
        newCodeTemplates.map(c => ({...c, defKey: c.applyFor, id: c.applyFor})), false, true)
        .map(t => {
            const newApplyFor = tempDataTypeSupports.filter(s => s.old === t.applyFor)[0];
            if (newApplyFor) {
                return _.omit({
                    ...t,
                    apply: newApplyFor.id,
                }, ['defKey', 'id']);
            }
            return _.omit(t, ['defKey', 'id']);
        });
    // 合并UI建议
    const uiHint = oldDataSource.profile?.uiHint || [];
    const newUiHint = newDataSource.profile?.uiHint || [];
    const tempUiHint = _mergeData(uiHint, newUiHint, true, false);
    // 合并数据字典
    const dicts = oldDataSource?.dicts || [];
    const newDicts = newDataSource?.dicts || [];
    const tempDicts = _mergeData(dicts, newDicts, true, false);
    // 合并类型匹配
    const mappings = oldDataSource.dataTypeMapping?.mappings || [];
    const newMappings = newDataSource.dataTypeMapping?.mappings || [];
    const tempMappings = _mergeData(mappings, newMappings, true, false);
    // 合并数据域
    const domains = oldDataSource.domains || [];
    const newDomains = newDataSource.domains || [];
    const tempDomains = _mergeData(domains, newDomains, true, false);
    // 合并数据表
    const entities = oldDataSource.entities || [];
    const getDb = (dataSource) => {
        return _.get(dataSource, 'profile.default.db',
            _.get(dataSource, 'profile.dataTypeSupports[0].id'));
    };
    const preDb = getDb(oldDataSource);
    const newDb = getDb(newDataSource) || preDb;
    // 合并baseType
    const newEntities = (selectEntity || []).map(e => ({
        ...e,
        isNew: true,
        properties: e.properties || oldDataSource?.profile?.default?.entityInitProperties || {},
        fields: (e.fields || []).map(f => ({
            ...f,
            baseType: _getFieldBaseType(f, tempDomains, tempMappings, newDb),
            extProps: f.extProps || oldDataSource?.profile?.extProps || {}
        })),
    }));
    const ignoreCaseEntities = (entities, newEntities) => {
        return newEntities.map((d) => {
            const currentData = (entities || [])
                .filter(e => e.defKey?.toLocaleLowerCase() === d.defKey?.toLocaleLowerCase())[0];
            if (currentData) {
                return {
                    ...d,
                    defKey: currentData.defKey,
                    fields: (d.fields || []).map((f) => {
                        const currentField = (currentData.fields || [])
                            .filter(e => e.defKey?.toLocaleLowerCase() === f.defKey?.toLocaleLowerCase())[0];
                        if (currentField) {
                            return {
                                ...f,
                                defKey: currentField.defKey,
                            };
                        }
                        return f;
                    }),
                };
            }
            return d;
        });
    };
    const tempEntities = _mergeData(entities, ignoreCaseEntities(entities, newEntities),
        true, true, (p, n, keys) => {
            if(ignoreProps) {
                // 来自非项目数据的合并 需要挑选数据合并 防止其他无效数据覆盖
                const ignoreKeys = ['notes', 'extProps'];
                return keys.filter(k => !ignoreKeys.includes(k));
            }
            return keys;
        });
    // S3-LINKS 整改：跨项目 id 撞号保护——导入概念/逻辑与目标同 id 但 defKey 不同时，
    // 属两个不同对象：导入方换新 id 追加并带 old 标记（供关联边/图引用按 old 映射到新 id），
    // 目标对象与目标 id 原样保留；defKey 相同仍按既有语义并入目标（沿用目标 id）。
    // 仅作用于概念/逻辑集合前置处理，不改全局 _mergeData 与物理导入
    const protectConceptLogicIdCollision = (pre, next) => (next || []).map((item) => {
        if (!item || !item.defKey) return item;
        const defKeyMatch = (pre || []).some(p => p && p.defKey === item.defKey);
        const idMatch = (pre || []).some(p => p && p.id === item.id);
        if (!defKeyMatch && idMatch) {
            return {...item, old: item.id, id: Math.uuid()};
        }
        return item;
    });
    const tempConceptEntities = _mergeData(oldDataSource.conceptEntities || [],
        protectConceptLogicIdCollision(oldDataSource.conceptEntities, newDataSource.conceptEntities), true, true);
    const tempLogicEntities = _mergeData(oldDataSource.logicEntities || [],
        protectConceptLogicIdCollision(oldDataSource.logicEntities, newDataSource.logicEntities), true, true);
    // 合并视图(直接追加，不合并)
    const views = oldDataSource.views || [];
    const newViewsKeys = views.map(d => d.defKey);
    const newViews = (newDataSource.views || []).map(d => {
        let defKey = d.defKey;
        if (newViewsKeys.includes(defKey)) {
            defKey = `${defKey}_1`;
            newViewsKeys.push(defKey);
        }
        return {
            ...d,
            old: d.id,
            id: Math.uuid(),
            defKey,
            fields: (d.fields || []).map(f => {
                if (f.refEntity) {
                    const currentEntityId = tempEntities.find(e => e.old === f.refEntity)?.id;
                    return {
                        ...f,
                        refEntity: currentEntityId || f.refEntity
                    }
                }
                return f;
            })
        }
    });
    const tempViews = views.concat(newViews);
    const isUpdateEntity = tempEntities.filter(e => e.old);

    const getCurrentEntity = (eId, fId, type) => {
        let tempData = {
            id: eId,
            refField: fId,
        }
        const newData = type === 'entity' ? newEntities : [];
        // 数据来源至新表 需要更新新表的ID和字段的ID
        const refEntityData =  newData.find(e => e.id === eId); // 新表
        if (refEntityData) {
            // 数据来源至新表 需要更新新表的ID和字段的ID
            const currentData = type === 'entity' ? isUpdateEntity : [];
            // 查找改表是否存在变更
            const refEntity = currentData.find(e => e.defKey === refEntityData.defKey); // 获取新的表数据
            if (refEntity) {
                // 获取旧的字段
                const refFieldKey = (refEntityData.fields || []).find(f => f.id === fId)?.defKey;
                // 获取新的字段
                const refField = (refEntity.fields || []).find(f => f.defKey === refFieldKey)?.id;
                if (refField) {
                    tempData = {
                        id: refEntity.id,
                        refField,
                    }
                }
            }
        }
        // 来源至非变更表 使用原始数据
        return tempData;
    };
    // 合并关系图(直接追加，不合并)
    const diagrams = oldDataSource.diagrams || [];
    const diagramsKeys = diagrams.map(d => d.defKey);
    const newDiagrams = (newDataSource.diagrams || []).map(d => {
        let defKey = d.defKey;
        if (diagramsKeys.includes(defKey)) {
            defKey = `${defKey}_1`;
            diagramsKeys.push(defKey);
        }
        return {
            ...d,
            old: d.id,
            id: Math.uuid(),
            defKey,
            canvasData: {
                ...d.canvasData,
                cells: (d.canvasData?.cells || []).map(c => {
                    if (c.shape === 'table') {
                        return {
                            ...c,
                            originKey: (c.type === 'C' ? tempConceptEntities : (c.type === 'L' ? tempLogicEntities
                                : tempEntities.concat(tempViews))).find(r => r.old === c.originKey)?.id || c.originKey,
                        };
                    } else if(c.shape === 'erdRelation') {
                        const getPort = ({cell, port} = {}) => {
                            const sourceOriginKey = (d.canvasData?.cells || []).filter(c => c.id === cell)[0];
                            if (!sourceOriginKey || sourceOriginKey.type === 'C'
                                || sourceOriginKey.type === 'L' || !port?.includes(separator)) return null;
                            const mapped = getCurrentEntity(sourceOriginKey.originKey, port.split(separator)[0], 'entity');
                            return mapped.refField !== port.split(separator)[0] ? mapped : null;
                        }
                        const sourcePort = getPort(c.source)?.refField;
                        const targetPort = getPort(c.target)?.refField;
                        return {
                            ...c,
                            source: {
                                ...c.source,
                                port: sourcePort ? `${sourcePort}${separator}out` : c.source?.port
                            },
                            target: {
                                ...c.target,
                                port: targetPort ? `${targetPort}${separator}in` : c.target?.port
                            },
                        }
                    }
                    return c;
                })
            }
        }
    });
    const tempDiagrams = diagrams.concat(newDiagrams);
    // 合并分组
    const removeGroupEntities = tempEntities.filter(e => e.old).map(e => e.old);
    const viewGroups = (oldDataSource.viewGroups || []);
    const newViewGroups = (newDataSource.viewGroups || []);
    const tempViewGroups = _mergeData(viewGroups, newViewGroups, true, false).map(g => {
        const currentGroupEntities = newEntities.filter(e => e.group && (e.group === g.id || e.group === g.old))
            .map((newE) => {
                const data = tempEntities.find(e => e.old === newE.id)
                if (data) {
                    return data.id;
                }
                return newE.id;
            });
        const refEntities = (g.refEntities || [])
            .filter(id => !removeGroupEntities.includes(id));
        if (currentGroupEntities.length > 0) {
            return {
                ...g,
                refEntities: [...new Set(refEntities.concat(currentGroupEntities))]
            };
        }
        return {
            ...g,
            refEntities,
        };
    });
    const mergeGroupData = (v, name, data) => {
        const newV = newViewGroups.filter(g => g.defKey === v.defKey)[0]?.[name];
        if(newV) {
            return [...new Set((v[name] || []).concat(newV.map(n => {
                const oldIndex = data.findIndex(d => d.old === n);
                if (oldIndex > -1) {
                    return data[oldIndex].id;
                }
                return n;
            })))].filter(id => data.findIndex(d => d.id === id) > -1);
        }
        return v[name] || [];
    }
    const refactor = (d, type) => {
        let tempD = d;
        if(d.isNew) {
            // 新增或者合并的数据表 需要进行一系列的处理
            const calcField = (f, names, namesData) => {
                // 更新字段的数据域/数据字典等
                let tempField = {...f};
                names.forEach((n, i) => {
                    const nameData = (namesData[i] || []).filter(name => name.old === f[n])[0];
                    tempField = {
                        ...tempField,
                        [n]: nameData?.id || f[n] || '',
                    }
                });
                return tempField;
            }
            const newData = type === 'entity' ? newEntities : newViews;
            const currentOldData = newData.find(e => e.id === d.old);
            const getCurrentFieldId = (fId) => {
                // 寻找新合并进来的数据 根据当前的字段名寻找新的字段ID
                if(currentOldData) {
                    const fieldDef = (currentOldData.fields || [])
                        .find(field => field.id === fId)?.defKey;
                    if (fieldDef) {
                        return (d.fields || [])
                            .find(field => field.defKey === fieldDef)?.id || fId;
                    }
                    return fId;
                }
                return fId;
            }
            const correlations = d.correlations || [];
            const indexes = d.indexes || [];
            tempD = {
                ...d,
                correlations: correlations.map(c => {
                    const myField = getCurrentFieldId(c.myField);
                    const refEntity = getCurrentEntity(c.refEntity, c.refField, type);
                    if (myField && refEntity) {
                        return {
                            ...c,
                            myField,
                            refEntity: refEntity.id,
                            refField: refEntity.refField,
                        }
                    }
                    return null;
                }).filter(f => !!f),
                indexes: indexes.map(i => {
                    return {
                        ...i,
                        fields: (i.fields || []).map(f => {
                            const fieldDefKey = getCurrentFieldId(f.fieldDefKey);
                            if (fieldDefKey) {
                                return {
                                    ...f,
                                    fieldDefKey
                                }
                            }
                            return null;
                        }).filter(f => !!f),
                    }
                }),
                fields: (d.fields || []).map((f) => {
                    return {
                        ...calcField(f, ['uiHint', 'refDict', 'domain', 'baseType'], [tempUiHint, tempUiHint, tempDomains, tempMappings]),
                    }
                })
            }
        }
        return _.omit(tempD, ['old', 'group', 'isNew']);
    }
    // S1 R6：目录/物理模型库合并先于返回值组装（实体与图的重映射需要容器映射表）
    const catalogMerge = (oldDataSource.profile?.modelCatalog || newDataSource.profile?.modelCatalog)
        ? mergeModelCatalog(oldDataSource.profile?.modelCatalog,
            newDataSource.profile?.modelCatalog, {conceptEntity: tempConceptEntities,
                logicEntity: tempLogicEntities, entity: tempEntities, view: tempViews,
                diagram: tempDiagrams, dict: tempDicts, legacyGroup: tempViewGroups},
            tempDataTypeSupports,
            {conceptEntities: newDataSource.conceptEntities || [],
                logicEntities: newDataSource.logicEntities || []})
        : null;
    const databaseOldNew = catalogMerge?.databaseMap || [];
    // 仅导入侧对象重映射物理归属：容器/类型 id 属于导入集合则换目标 id；
    // 不属于（悬空或撞目标同号）一律撤归属回收，绝不保留可能指向目标同号对象的旧 id
    const importedTypeIds = new Set((newDataSource.profile?.dataTypeSupports || []).map(d => d.id));
    const remapImportedPhysical = (obj) => {
        if (obj.physicalDatabaseId == null && obj.physicalDbTypeId == null) return obj;
        const next = {...obj};
        if (next.physicalDatabaseId != null) {
            const dbHit = databaseOldNew.filter(m => m.old === next.physicalDatabaseId)[0];
            if (dbHit) next.physicalDatabaseId = dbHit.id;
            else delete next.physicalDatabaseId;
        }
        if (next.physicalDbTypeId != null) {
            if (importedTypeIds.has(next.physicalDbTypeId)) {
                const typeHit = tempDataTypeSupports.filter(t => t.old === next.physicalDbTypeId)[0];
                if (typeHit && typeHit.id !== next.physicalDbTypeId) next.physicalDbTypeId = typeHit.id;
            } else {
                delete next.physicalDbTypeId;
            }
        }
        return next;
    };
    // S2 G07：仅导入侧对象重建来源逻辑溯源键——源逻辑实体随导入则 old→目标 id，
    // 字段按 defKey 对齐到合并后逻辑实体；源没随导入一律清除可选来源，
    // 不保留可能碰巧指向目标项目同号对象的旧 id
    // 整改F2：物理字段来源（fields[].logicalFieldId）同样按所属源逻辑实体
    // 上下文重映射；此前仅重映射实体级来源，子字段来源残留旧 id
    const clearFieldLogicOrigins = (fields) => (fields || []).map((f) => {
        if (f == null || f.logicalFieldId == null) return f;
        return _.omit(f, 'logicalFieldId');
    });
    const remapFieldLogicOrigins = (fields, sourceLogic, hit) => (fields || []).map((f) => {
        if (f == null || f.logicalFieldId == null) return f;
        const sourceField = (sourceLogic.fields || [])
            .filter(x => x.id === f.logicalFieldId)[0];
        const targetField = sourceField && (hit.fields || [])
            .filter(x => x.defKey === sourceField.defKey)[0];
        return targetField ? {...f, logicalFieldId: targetField.id}
            : _.omit(f, 'logicalFieldId');
    });
    const remapImportedLogicOrigin = (obj) => {
        const hasFieldOrigin = (obj.fields || [])
            .some(f => f != null && f.logicalFieldId != null);
        if (obj.logicalEntityId == null && obj.logicalFieldId == null && !hasFieldOrigin) {
            return obj;
        }
        const next = {...obj};
        if (next.logicalEntityId != null) {
            // 未匹配项由 _mergeData 按原 id 原样并入（无 old），需同时按 id 命中
            const hit = tempLogicEntities
                .filter(l => l.old === next.logicalEntityId
                    || (l.old == null && l.id === next.logicalEntityId))[0];
            const sourceLogic = (newDataSource.logicEntities || [])
                .filter(l => l.id === next.logicalEntityId)[0];
            if (!hit || !sourceLogic) {
                delete next.logicalEntityId;
                delete next.logicalFieldId;
                next.fields = clearFieldLogicOrigins(next.fields);
                return next;
            }
            next.logicalEntityId = hit.id;
            if (next.logicalFieldId != null) {
                const sourceField = (sourceLogic.fields || [])
                    .filter(f => f.id === next.logicalFieldId)[0];
                const targetField = sourceField && (hit.fields || [])
                    .filter(f => f.defKey === sourceField.defKey)[0];
                if (targetField) next.logicalFieldId = targetField.id;
                else delete next.logicalFieldId;
            }
            next.fields = remapFieldLogicOrigins(next.fields, sourceLogic, hit);
        } else {
            delete next.logicalFieldId;
            next.fields = clearFieldLogicOrigins(next.fields);
        }
        return next;
    };
    // METADATA：AI 质量规则集/词元随导入合并——词元配对复用/撞号换新、规则集
    // id 避让且默认停用、scope 按合并集合重绑；未随导入的对象（含源标准字段库）
    // 一律未解析留诊断，绝不绑定目标同号对象；目标已有 quality/未知设置保持
    const metadataMerge = mergeProjectMetadataForImport({
        targetProfile: oldDataSource.profile,
        sourceProfile: newDataSource.profile,
        merged: {entities: tempEntities, logicEntities: tempLogicEntities,
            conceptEntities: tempConceptEntities},
        sources: {entities: newEntities,
            logicEntities: newDataSource.logicEntities || [],
            conceptEntities: newDataSource.conceptEntities || []},
        makeId: () => Math.uuid(),
    });
    // M4A：指标存储随导入合并——源 profile.metricPlatform 不静默丢弃；概念/定义/
    // 版本/字典/绑定显式并入（code/id 冲突换新留诊断），绑定端点仅解析到随导入
    // 合并的对象，未随导入转 unresolved；目标既有草案/发布/未知键原样保留
    const metricPlatformMerge = mergeMetricPlatformForImport({
        targetProfile: oldDataSource.profile,
        sourceProfile: newDataSource.profile,
        merged: {entities: tempEntities, logicEntities: tempLogicEntities,
            conceptEntities: tempConceptEntities},
        sources: {entities: newEntities,
            logicEntities: newDataSource.logicEntities || [],
            conceptEntities: newDataSource.conceptEntities || []},
        makeId: () => Math.uuid(),
    });
    return {
        ...oldDataSource,
        domains: tempDomains.map(d => {
            const mIndex = tempMappings.findIndex(t => t.old === d.applyFor);
            if (mIndex > -1) {
                return {
                    ..._.omit(d, 'old'),
                    applyFor: tempMappings[mIndex].id,
                };
            }
            return _.omit(d, 'old');
        }),
        dataTypeMapping: {
            ...oldDataSource.dataTypeMapping,
            mappings: tempMappings.map(m => {
                return _.omit(Object.keys(m).reduce((p, n) => {
                    const mIndex = tempDataTypeSupports.findIndex(t => t.old === n);
                    if (mIndex > -1) {
                        return {
                            ...p,
                            [tempDataTypeSupports[mIndex].id]: m[n],
                        };
                    }
                    return {
                        ...p,
                        [n]: m[n],
                    };
                }, _.pick(m, ['defKey', 'id', 'defName'])), 'old');
            })
        },
        dicts: tempDicts.map(t => _.omit(t, 'old')),
        profile: {
            ...oldDataSource.profile,
            codeTemplates: tempCodeTemplates,
            dataTypeSupports: tempDataTypeSupports.map(t => _.omit(t, 'old')),
            uiHint: tempUiHint.map(t => _.omit(t, 'old')),
            ...(metadataMerge?.quality ? {quality: metadataMerge.quality} : {}),
            ...(metadataMerge?.fieldRecommendation
                ? {fieldRecommendation: metadataMerge.fieldRecommendation} : {}),
            ...(metricPlatformMerge ? {metricPlatform: metricPlatformMerge} : {}),
            ...(catalogMerge ? {modelCatalog: catalogMerge.catalog} : {}),
        },
        conceptEntities: tempConceptEntities.map(e => ({..._.omit(e, 'old'), type: 'C', fields: [], headers: []})),
        logicEntities: tempLogicEntities.map(e => _.omit(e, 'old')),
        entities: tempEntities.map(e => {
            const result = refactor(e, 'entity');
            // 仅导入来源（匹配项带 old / 新增项带 isNew）重映射物理库归属与来源逻辑溯源键
            return (e.old || e.isNew)
                ? remapImportedLogicOrigin(remapImportedPhysical(result)) : result;
        }),
        views: tempViews.map(e => refactor(e, 'view')),
        diagrams: tempDiagrams.map(t => (t.old
            ? remapImportedPhysical(_.omit(t, ['old'])) : _.omit(t, ['old']))),
        viewGroups: tempViewGroups.map(v => {
            return _.omit({
                ...v,
                refViews: mergeGroupData(v, 'refViews', tempViews),
                refDiagrams: mergeGroupData(v, 'refDiagrams', tempDiagrams),
                refDicts: mergeGroupData(v, 'refDicts', tempDicts),
                refEntities: mergeGroupData(v, 'refEntities', tempEntities),
                refConceptEntities: mergeGroupData(v, 'refConceptEntities', tempConceptEntities),
                refLogicEntities: mergeGroupData(v, 'refLogicEntities', tempLogicEntities),
            }, 'old')
        }),
    };
};

export const getAllData = (params) => {
    const data = params.dataSource;
    const memberTypes = {
        refConceptEntities: 'conceptEntity', refLogicEntities: 'logicEntity',
        refEntities: 'entity', refViews: 'view', refDiagrams: 'diagram', refDicts: 'dict',
    };
    const categories = getCatalogCategories(data);
    const getGroup = (type, d) => categories.filter(category => {
        const group = category.legacyGroupId
            ? (data.viewGroups || []).find(g => g.id === category.legacyGroupId) : null;
        const members = category.legacyGroupId ? group?.[type] : category.members?.[memberTypes[type]];
        return (members || []).includes(d.id);
    }).map(category => ({
        name: category.defName || category.defKey || '', defKey: category.defKey, id: category.id,
    }));
    const entityData = (data.entities || [])
        .map(e => ({...e, type: 'refEntities'}))
        .concat((data.views || []).map(v => ({...v, type: 'refViews'})))
        .map((b) => {
            return {
                ...b,
                groups: getGroup(b.type, b),
            };
        });
    const logicEntityData = (data.logicEntities || [])
        .map((b) => {
            return {
                ...b,
                type: 'refLogicEntities',
                groups: getGroup('refLogicEntities', b),
            };
        });
    const conceptEntityData = (data.conceptEntities || []).map(b => ({
        ...b, type: 'refConceptEntities', groups: getGroup('refConceptEntities', b),
    }));
    const diagramData = (data.diagrams || [])
        .map((b) => {
            return {
                ...b,
                type: 'refDiagrams',
                groups: getGroup('refDiagrams', b),
            };
        });
    const getDiagramRefs = (id) => {
        return diagramData.map((d) => {
            const cells = d.canvasData?.cells || [];
            const cell = cells.find(c => c.shape === 'table' && c.originKey === id);
            if (!cell) {
                return null;
            }
            const base = {
                id: d.id,
                defKey: d.defKey,
                defName: d.defName,
                groups: d.groups,
                cellId: cell.id,
            };
            if (d.id === 'home-cover') {
                return null;
            }
            if (id === 'home-cover') {
                return null;
            }
            return base;
        }).filter(d => !!d);
    };
    const dictData = (data.dicts || []).map((d) => {
        const groups = getGroup('refDicts', d);
        return {
            ...d,
            type: 'refDicts',
            groups,
        };
    });
    return [
        {
            key: 'entities',
            data: entityData.map((e) => {
                const groups = e.groups.map(g => g.name).join('|');
                return {
                    ...e,
                    diagramRefs: getDiagramRefs(e.id),
                    suggest: `${e.defKey}-${e.defName}${groups ? `@${groups}` : ''}`,
                };
            }),
        },
        {
            key: 'conceptEntities',
            data: conceptEntityData.map(e => {
                const groups = e.groups.map(g => g.name).join('|');
                return {...e, diagramRefs: getDiagramRefs(e.id),
                    suggest: `${e.defKey}-${e.defName}${groups ? `@${groups}` : ''}`};
            }),
        },
        {
            key: 'logicEntities',
            data: logicEntityData.map((e) => {
                const groups = e.groups.map(g => g.name).join('|');
                return {
                    ...e,
                    diagramRefs: getDiagramRefs(e.id),
                    suggest: `${e.defKey}-${e.defName}${groups ? `@${groups}` : ''}`,
                };
            }),
        },
        {
            key: 'diagrams',
            data: diagramData.map((d) => {
                const groups = d.groups.map(g => g.name).join('|');
                return {
                    ...d,
                    suggest: `${d.defKey}-${d.defName || d.defKey}${groups ? `@${groups}` : ''}`,
                };
            }),
        },
        {
            key: 'fields',
            data: entityData.concat(logicEntityData).reduce((a, b) => {
                return a.concat((b.fields || []).map((f) => {
                    // 模块名（没有则省略）/表(视图）代码[表显示名] /字段代码[字段显示名]
                    const groups = b.groups.map(g => g.name).join('|');
                    return {
                        ...f,
                        type: b.type,
                        groups: b.groups,
                        entity: b.id,
                        suggest: `${f.defKey}-${f.defName}@${b.defKey}-${b.defName}${groups ? `@${groups}` : ''}`,
                    };
                }));
            }, []),
        },
        {
            key: 'dicts',
            data: dictData.map((d) => {
                const groups = d.groups.map(g => g.name).join('|');
                return {
                    ...d,
                    suggest: `${d.defKey}-${d.defName}${groups ? `@${groups}` : ''}`,
                };
            }),
        },
        {
            key: 'dictItems',
            data: dictData.reduce((a, b) => {
                return a.concat(b.items.map((i) => {
                    const groups = b.groups.map(g => g.name).join('|');
                    return {
                        ...i,
                        type: b.type,
                        groups: b.groups,
                        dict: b.id,
                        suggest: `${i.defKey}-${i.defName}@${b.defKey}-${b.defName}${groups ? `@${groups}` : ''}`,
                    };
                }));
            }, []),
        },
        {
            key: 'standardFields',
            data: (data.standardFields || []).reduce((a, b) => {
                return a.concat(b.fields.map((f) => {
                    return {
                        ...f,
                        groups: [{id: b.id, name: b.id}],
                        suggest: `${f.defKey}-${f.defName}@${b.defKey}-${b.defName}`,
                    };
                }));
            }, []),
        },
    ];
};

export const _getAllDataSQLByFilter = (data, code, filterTemplate, filterDefKey) => {
    // 获取项目的一些配置信息
    const getDataSourceProfile = (data) => {
        const dataSource = {...data};
        const datatype = _.get(dataSource, 'dataTypeMapping.mappings', []);
        const allTemplate = _.get(dataSource, 'profile.codeTemplates', []);
        const sqlSeparator = _.get(dataSource, 'profile.sql.delimiter', ';') || ';';
        return {
            dataSource,
            datatype,
            allTemplate,
            sqlSeparator
        };
    };
    // 获取全量脚本（删表，建表，建索引，表注释）
    const { dataSource, allTemplate, sqlSeparator } = getDataSourceProfile(data);
    const entities = dataSource.entities || [];
    const getTemplate = (templateShow) => {
        return allTemplate.filter(t => t.applyFor === code)[0]?.[templateShow] || '';
    };
    const getFilterData = (name) => {
        return (dataSource[name] || []).filter(e => {
            if (filterDefKey) {
                return (filterDefKey[name] || []).includes(e.id);
            }
            return true;
        }).map(e => ({
            ...e,
            datatype: name,
            groupType: `ref${firstUp(name)}`
        }));
    };
    let sqlString = '';
    try {
        const tempData = code === 'dictSQLTemplate' ? getFilterData('dicts') : getFilterData('entities')
            .concat(getFilterData('views'));
        sqlString += tempData.map(e => {
            const tempTemplate = [...filterTemplate];
            let tempData = '';
            let data;
            if (code === 'dictSQLTemplate') {
                data = {
                    dict: _.omit(e, ['groupType', 'datatype']),
                }
            } else {
                const name = e.datatype === 'entities' ? 'entity' : 'view';
                const childData = {
                    ..._.omit(e, ['groupType', 'datatype']),
                    env: _getDefaultEnv(e),
                    fields: (e.fields || []).map(field => {
                        return {
                            ...field,
                            ..._transform(field, dataSource, code)
                        }
                    }),
                    indexes: (e.indexes || []).map(i => {
                        return {
                            ...i,
                            fields: (i.fields || []).map(f => {
                                const field = (e.fields || []).find(ie => f.fieldDefKey === ie.id);
                                return {
                                    ...f,
                                    fieldDefKey: field?.defKey || '',
                                };
                            })
                        }
                    }),
                    correlations: (e.correlations || []).map(c => {
                        const refEntityData = entities.find(r => r.id === c.refEntity);
                        if(refEntityData) {
                            return {
                                ...c,
                                myField: (e.fields || []).find(field => field.id === c.myField)?.defKey,
                                refEntity: refEntityData?.defKey,
                                refField: (refEntityData.fields || []).find(field => field.id === c.refField)?.defKey,
                            }
                        }
                        return null
                    }).filter(e => !!e)
                };
                if (name === 'view') {
                    childData.refEntities = dataSource?.entities
                        ?.filter(e => childData?.refEntities.includes(e.id))
                        ?.map(e => e.defKey);
                }
                data = {
                    entity: childData,
                    view: childData,
                }
            }
            const templateData = {
                ...data,
                group: (dataSource.viewGroups || [])
                    .filter(g => (g[e.groupType] || []).includes(e.id))
                    .map(g => _.pick(g, ['defKey', 'defName'])),
                separator: sqlSeparator
            };
            if (tempTemplate.includes('createTable')) {
                tempTemplate.push('createView');
            }
            tempTemplate.filter(t => {
                if (e.datatype === 'entities') {
                    return t !== 'createView';
                }
                return t !== 'createTable';
            }).forEach(f => {
                const code = `${_getTemplateString(getTemplate(f), templateData)}`;
                tempData += code ? `${code}\n` : '';
            });
            return tempData;
        }).join('');
    } catch (e) {
        console.log(e);
        sqlString = JSON.stringify(e.message);
    }
    // const DDLToggleCase = dataSource?.profile?.DDLToggleCase || '';
    // if (DDLToggleCase) {
    //   return DDLToggleCase === 'U' ? sqlString.toLocaleUpperCase() : sqlString.toLocaleLowerCase();
    // }
    return sqlString;
};

export const id2DefSplit = '[';

export const _def2Id = (fields, dataSource) => {
    const domains = dataSource?.domains || [];
    const mappings = dataSource?.dataTypeMapping?.mappings || [];
    const dicts = dataSource?.dicts || [];
    const uiHints = _.get(dataSource, 'profile.uiHint', []);
    const db = _.get(dataSource, 'profile.default.db', _.get(dataSource, 'profile.dataTypeSupports[0].id'));
    // domain refDict uiHint type
    const refactorName = (f, data, name, defaultName = name) => {
        const d = data.find(d => d.id === f[name]);
        return d ? `${defaultName === 'type' ? d[db] : d.defKey}[${d.defName}]` : f[defaultName]
    };
    return fields.map(f => {
        const temp = {...f};
        if(f.baseType) {
            temp.type = refactorName(f, mappings, 'baseType', 'type')
            temp.baseType = refactorName(f, mappings, 'baseType')
        }
        if(f.domain) {
            temp.domain = refactorName(f, domains, 'domain')
        }
        if(f.refDict) {
            temp.refDict = refactorName(f, dicts, 'refDict')
        }
        if(f.uiHint) {
            temp.uiHint = refactorName(f, uiHints, 'uiHint')
        }
        return temp
    })
}

export const _id2Def = (fields, dataSource) => {
    const domains = dataSource?.domains || [];
    const mappings = dataSource?.dataTypeMapping?.mappings || [];
    const dicts = dataSource?.dicts || [];
    const uiHints = _.get(dataSource, 'profile.uiHint', []);
    const db = _.get(dataSource, 'profile.default.db', _.get(dataSource, 'profile.dataTypeSupports[0].id'));
    // domain refDict uiHint type
    const refactorName = (f, data, name, defaultName = name) => {
        if(f[name].includes(id2DefSplit)) {
            const defKey = f[name].split(id2DefSplit)[0];
            const d = data.find(m => m.defKey === defKey);
            return d ? d.id : f[defaultName]
        }
        return f[defaultName]
    };
    return fields.map(f => {
        const temp = {...f};
        if(f.type && f.type.includes(id2DefSplit)) {
            temp.type = f.type.split(id2DefSplit)[0];
        }
        if(f.domain) {
            temp.domain = refactorName(f, domains, 'domain');
        }
        if(f.baseType && f.baseType.includes(id2DefSplit)) {
            temp.baseType = refactorName(f, mappings, 'baseType');
        } else {
            temp.baseType = _getFieldBaseType(temp, domains, mappings, db);
        }
        if(f.refDict) {
            temp.refDict = refactorName(f, dicts, 'refDict');
        }
        if(f.uiHint) {
            temp.uiHint = refactorName(f, uiHints, 'uiHint');
        }
        return temp
    })
}


export const _mergeId = (newFields, oldFields) => {
    return newFields.map(f => {
       const old = oldFields.find(o => o.id === f.id);
       if(old) {
           return {
               ...old,
               ...f,
           }
       }
       return f;
    });
}

export const execCheck = (dataSource, checkId) => {
    const namingRules = (dataSource.namingRules || []).filter(r => r.enable);
    let d = (dataSource.entities || []).concat(dataSource.logicEntities || [])
        .find(d => d.id === checkId);
    // 规则自身出错和“不符合规范”是两回事：出错时带上 error，由界面单独显示
    const execFunction = (code, data) => {
        try {
            // eslint-disable-next-line no-new-func
            return {result: new Function('data', code)(data)};
        } catch (e) {
            return {result: false, error: e?.message || String(e)};
        }
    }
    const allEntities = (dataSource.entities || []).concat(dataSource.logicEntities || []);
    const fields = (d.fields || []).map(f => ({...f, ..._transform(f, dataSource)}));
    // 传给规则的数据表：字段带上转换后的类型（dbType），关联关系附带代码（库里只存了 ID）
    const ruleEntity = {
        ...d,
        fields,
        correlations: (d.correlations || []).map(c => {
            const refEntity = allEntities.find(e => e.id === c.refEntity);
            return {
                ...c,
                myFieldDefKey: fields.find(f => f.id === c.myField)?.defKey || c.myField,
                refEntityDefKey: refEntity?.defKey || c.refEntity,
                refFieldDefKey: (refEntity?.fields || []).find(f => f.id === c.refField)?.defKey || c.refField,
            };
        }),
    };
    return {
        dataId: d.id,
        checkResult: namingRules.reduce((p, n) => {
            const typeName = d.type === 'L' ? 'logicEntity' : 'entity';
            if(n.applyObjectType === d.type) {
                if(n.applyFieldType === 'entity') {
                    return p.concat({
                        ruleId: n.id,
                        dataId: d.id,
                        applyFieldType: n.applyFieldType,
                        ruleControlIntensity: n.controlIntensity,
                        ...execFunction(n.programCode, {
                            [typeName]: ruleEntity
                        })
                    });
                } else if(n.applyFieldType === 'field') {
                    return p.concat(fields.map(f => {
                        return {
                            ruleId: n.id,
                            dataId: f.id,
                            applyFieldType: n.applyFieldType,
                            ruleControlIntensity: n.controlIntensity,
                            ...execFunction(n.programCode, {
                                [typeName]: ruleEntity,
                                field: f
                            })
                        }
                    }))
                } else if(n.applyFieldType === 'index') {
                    return p.concat((d.indexes || []).map(i => {
                        const tempData = {
                            ...i,
                            fields: (i.fields || []).map(f => {
                                const field = (d.fields || []).find(ie => f.fieldDefKey === ie.id);
                                return {
                                    ...f,
                                    fieldDefKey: field?.defKey || '',
                                };
                            })
                        };
                        return {
                            ruleId: n.id,
                            dataId: i.id,
                            applyFieldType: n.applyFieldType,
                            ruleControlIntensity: n.controlIntensity,
                            ...execFunction(n.programCode, {
                                [typeName]: ruleEntity,
                                index: tempData
                            })
                        }
                    }))
                }
            }
            return p;
        }, [])
    }
}
