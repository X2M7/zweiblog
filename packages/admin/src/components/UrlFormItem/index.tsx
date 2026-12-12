import { errorImg } from '@/pages/Static/img';
import { getImgLink } from '@/pages/Static/img/tools';
import { BROWSER_CROPPABLE_IMAGE_ACCEPT, IMAGE_UPLOAD_ACCEPT } from '@/constants/imageUpload';
import { ProFormText } from '@ant-design/pro-form';
import { Image, message, Space } from 'antd';
import { debounce } from 'lodash';
import { useEffect, useMemo, useRef, useState } from 'react';
import { initializationHeaders } from '@/services/zwei-blog/initialization';
import UploadBtn from '../UploadBtn';
import {
  getUploadKey,
  shouldApplyUploadResult,
  useUploadActivityTracker,
} from '../UploadBtn/uploadActivity';

export default function (props: {
  name: string;
  label: string;
  placeholder: string;
  required: boolean;
  formRef: any;
  setupKey?: string;
  isFavicon?: boolean;
}) {
  const [url, setUrl] = useState('');
  const authorization = initializationHeaders(props.setupKey || '')?.Authorization;
  const [uploadLoading, setUploadLoading] = useState(false);
  const latestUploadKey = useRef<string>();
  const uploadActivity = useUploadActivityTracker(setUploadLoading);
  const handleOnChange = debounce((ev) => {
    const val = ev?.target?.value;
    if (val && val != url) {
      setUrl(val);
    }
  }, 500);
  useEffect(() => {
    if (props.formRef && props.formRef.getFieldValue) {
      const src = props.formRef.getFieldValue(props.name);
      setUrl(src);
    }
    if (props.formRef?.current?.getFieldValue) {
      const src = props.formRef.current.getFieldValue(props.name);
      setUrl(src);
    }
  }, [props, setUrl]);
  const dest = useMemo(() => {
    let r = props.setupKey !== undefined ? '/api/admin/init/upload' : '/api/admin/img/upload';
    if (props.isFavicon) {
      r = r + '?favicon=true';
    }
    return r;
  }, [props]);
  const handleUploadFinish = (info: any) => {
    if (!shouldApplyUploadResult(latestUploadKey.current, info)) return;
    if (info?.response?.data?.isNew) {
      message.success(`${info.name} 上传成功!`);
    } else {
      message.warning(`${info.name} 已存在!`);
    }
    const src = getImgLink(info?.response?.data?.src);
    setUrl(src);
    if (props?.formRef?.setFieldsValue) {
      const oldVal = props.formRef.getFieldsValue();
      props?.formRef?.setFieldsValue({
        ...oldVal,
        [props.name]: src,
      });
    }
    if (props.formRef?.current?.setFieldsValue) {
      const oldVal = props.formRef.current.getFieldsValue();
      props?.formRef?.current.setFieldsValue({
        ...oldVal,
        [props.name]: src,
      });
    }
  };
  const handleUploadStart = (info: any) => {
    latestUploadKey.current = getUploadKey(info);
  };
  return (
    <>
      <ProFormText
        name={props.name}
        label={props.label}
        required={props.required}
        placeholder={props.placeholder}
        tooltip="上传之前需要设置好图床哦，默认为本地图床。"
        fieldProps={{
          onChange: handleOnChange,
        }}
        extra={
          <div style={{ display: 'flex', alignItems: 'center', marginTop: '10px' }}>
            <Image
              src={url || ''}
              fallback={errorImg}
              alt={`${props.label}预览`}
              height={100}
              width={100}
              style={{
                objectFit: 'contain',
                backgroundColor: 'rgba(127, 127, 127, 0.08)',
              }}
            />
            <Space style={{ marginLeft: 10 }} wrap>
              <UploadBtn
                setLoading={setUploadLoading}
                activity={uploadActivity}
                loading={uploadLoading}
                muti={false}
                crop={false}
                text="上传原图"
                onStart={handleUploadStart}
                onFinish={handleUploadFinish}
                url={dest}
                authorization={authorization}
                accept={IMAGE_UPLOAD_ACCEPT}
              />
              <UploadBtn
                setLoading={setUploadLoading}
                activity={uploadActivity}
                loading={uploadLoading}
                muti={false}
                crop={true}
                text="裁剪上传"
                onStart={handleUploadStart}
                onFinish={handleUploadFinish}
                url={dest}
                authorization={authorization}
                accept={BROWSER_CROPPABLE_IMAGE_ACCEPT}
              />
            </Space>
          </div>
        }
        rules={props.required ? [{ required: true, message: '这是必填项' }] : undefined}
      />
    </>
  );
}
