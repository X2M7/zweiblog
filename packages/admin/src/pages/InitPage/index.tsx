import Footer from '@/components/Footer';
import { fetchInit, initializationHeaders } from '@/services/zwei-blog/initialization';
import ProCard from '@ant-design/pro-card';
import { ProFormInstance } from '@ant-design/pro-form';
import { Alert, Input, message, Modal } from 'antd';
import { useHistory } from 'umi';
//@ts-ignore
import styles from './index.less';

import { ProFormText, StepsForm } from '@ant-design/pro-components';

import SiteInfoForm from '@/components/SiteInfoForm';
import { encryptPwd } from '@/services/zwei-blog/encryptPwd';
import { useRef, useState } from 'react';

const InitPage = () => {
  const history = useHistory();
  const formMapRef = useRef<React.MutableRefObject<ProFormInstance<any> | undefined>[]>([]);
  const formRef1 = useRef<ProFormInstance>();
  const formRef2 = useRef<ProFormInstance>();
  const [setupKey, setSetupKey] = useState('');
  if (!window.isSecureContext) {
    return (
      <Alert
        type="warning"
        message="请通过 HTTPS 或本机地址初始化。Use HTTPS or localhost for setup."
        description="可使用 SSH 隧道转发到本机，然后访问 http://localhost:8080/admin/init。"
      />
    );
  }
  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <ProCard
          title={
            <div>
              <p style={{ fontSize: 20, marginBottom: 0 }}>欢迎使用 ZweiBlog 个人博客系统</p>
              <a target={'_blank'} rel="noreferrer" href="https://github.com/X2M7/zweiblog#readme">
                帮助文档
              </a>
            </div>
          }
        >
          <label htmlFor="setup-key">初始化密钥 / Setup key</label>
          <Input.Password
            id="setup-key"
            value={setupKey}
            autoComplete="off"
            placeholder="粘贴当前密钥 / Paste the current key"
            onChange={(event) => setSetupKey(event.target.value.trim())}
          />
          <p style={{ maxWidth: 580 }}>
            在服务器的 Compose 目录运行{' '}
            <code>sudo docker compose exec zweiblog cat /var/log/init.key</code>。 密钥每 30
            分钟更新，过期后可在此替换。Read the current key on the server. It rotates every 30
            minutes.
          </p>
          <StepsForm
            formMapRef={formMapRef}
            onFinish={async (values) => {
              const { name, password, ...siteInfo } = values;
              const newData = {
                user: {
                  username: name,
                  password: encryptPwd(name, password),
                },
                siteInfo,
              };
              try {
                await fetchInit(newData, setupKey);
                setSetupKey('');
                Modal.success({
                  title: '初始化成功!',
                  content:
                    '首次使用请记得去后台 “站点管理/评论管理” 中注册一下评论系统的管理员账号哦！评论通知等设置可在 “系统设置/评论设置” 中找到。',
                  onOk: () => {
                    history.push('/user/login');
                  },
                  onCancel: () => {
                    history.push('/user/login');
                  },
                });
                return true;
              } catch (error) {
                message.error(error instanceof Error ? error.message : '初始化失败');
                return false;
              }
            }}
          >
            <StepsForm.StepForm
              name="step1"
              title="配置用户"
              onFinish={async () => {
                if (initializationHeaders(setupKey)) return true;
                message.error('请输入有效的初始化密钥。Enter the setup key from init.key.');
                return false;
              }}
            >
              <Alert
                type="info"
                message="初始化页面所有配置都可在初始化后进入后台修改。"
                style={{ marginBottom: 8 }}
              ></Alert>
              <ProFormText
                name="name"
                required={true}
                rules={[{ required: true, message: '这是必填项' }]}
                label="登录用户名"
                placeholder={'请输入登录用户名'}
              ></ProFormText>
              {/* <ProFormText
                name="nickname"
                required={true}
                rules={[{ required: true, message: '这是必填项' }]}
                label="昵称"
                placeholder={'请输入昵称（显示的名字）'}
              ></ProFormText> */}
              <ProFormText.Password
                name="password"
                required={true}
                rules={[{ required: true, message: '这是必填项' }]}
                label="登录密码"
                placeholder={'请输入登录密码'}
              ></ProFormText.Password>
            </StepsForm.StepForm>
            <StepsForm.StepForm
              name="step2"
              title={'基本配置'}
              formRef={formRef1}
              onFinish={async (values) => {
                let ok = true;
                try {
                  new URL(values.baseUrl);
                } catch (err) {
                  ok = false;
                }
                if (!ok) {
                  Modal.warn({
                    title: '网站 URL 不合法！',
                    content: (
                      <div>
                        <p>请输入包含完整协议的 URL</p>
                        <p>例: https://blog.example.com</p>
                      </div>
                    ),
                  });
                  return false;
                }
                return true;
              }}
            >
              <Alert
                type="info"
                message="默认的上传图片会到内置图床，如需配置 oss 图床，可在初始化后去设置页更改。初始化页面所有配置都可在初始化后进入后台修改。"
                style={{ marginBottom: 8 }}
              ></Alert>
              <SiteInfoForm
                showRequire={true}
                showOption={false}
                showLayout={false}
                form={formRef1}
                setupKey={setupKey}
              />
            </StepsForm.StepForm>
            <StepsForm.StepForm name="step3" title={'高级配置'} formRef={formRef2}>
              <Alert
                type="info"
                message="默认的上传图片会到内置图床，如需配置 oss 图床，可在初始化后去设置页更改。初始化页面所有配置都可在初始化后进入后台修改。"
                style={{ marginBottom: 8 }}
              ></Alert>
              <SiteInfoForm
                showRequire={false}
                showOption={true}
                showLayout={false}
                form={formRef2}
                setupKey={setupKey}
              />
            </StepsForm.StepForm>
            <StepsForm.StepForm name="step4" title={'布局配置'}>
              <Alert
                type="info"
                message="初始化页面所有配置都可在初始化后进入后台修改。"
                style={{ marginBottom: 8 }}
              ></Alert>
              <SiteInfoForm
                setupKey={setupKey}
                showRequire={false}
                showOption={false}
                showLayout={true}
                form={null}
              />
            </StepsForm.StepForm>
          </StepsForm>
        </ProCard>
      </div>
      <Footer />
    </div>
  );
};
export default InitPage;
