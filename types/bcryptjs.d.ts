declare module "bcryptjs" {
  const bcrypt: {
    hash(plainText: string, saltRounds: number): Promise<string>;
    compare(plainText: string, encrypted: string): Promise<boolean>;
  };
  export default bcrypt;
}