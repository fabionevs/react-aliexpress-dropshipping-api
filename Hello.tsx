import React from "react";
import PostInfo from "./PostInfo";

export default ({ name }) => {
  return (
    <h1>
      <PostInfo />
      Hello {name}!
    </h1>
  );
};
