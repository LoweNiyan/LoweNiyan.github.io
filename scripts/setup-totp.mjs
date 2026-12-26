import { Secret, TOTP } from 'otpauth';
import qr from 'qrcode-terminal';

if (!process.stdout.isTTY) throw new Error('请在本地交互式终端运行，禁止将密钥重定向到文件。');
const secret = new Secret({ size: 20 });
const otp = new TOTP({ issuer: 'nyan.work', label: 'root', secret, period: 30, digits: 6 });
console.log('仅在私密环境扫码。不要截图、上传、提交或分享本次输出。');
qr.generate(otp.toString(), { small: true });
console.log('将以下值存为 Cloudflare Pages 生产环境 Secret：TOTP_SECRET');
console.log(secret.base32);
console.log('每次运行都会生成新密钥。仅在首次绑定或换绑时替换线上配置。完成后关闭并清除终端记录。');
