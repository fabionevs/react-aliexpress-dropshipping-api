import React, { useContext } from "react";
import { AppCtx } from "./appctx";

const PostInfo = () => {
  const appContext = useContext(AppCtx);
  return (
    <div>
      <div>Name: {appContext.name},</div>
      <div>Author: {appContext.author},</div>
      <div>Url: {appContext.url}</div>
    </div>
  );
};

export default PostInfo;
